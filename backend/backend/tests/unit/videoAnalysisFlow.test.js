// tests/unit/videoAnalysisFlow.test.js — when Gemini fails, a video is marked 'failed' (not
// 'completed' with placeholder text), and videos holding the old placeholder can be retried.
// Models and AI are mocked; nothing touches a database or Gemini.
jest.mock('../../models/VideoReflection', () => ({ updateOne: jest.fn().mockResolvedValue({}), findOne: jest.fn() }));
jest.mock('../../models/User', () => ({ findById: () => ({ select: () => ({ lean: async () => ({ language: 'en' }) }) }) }));
jest.mock('../../utils/videoAnalysis', () => ({ analyzeVideoReflection: jest.fn() }));
jest.mock('../../utils/embeddings', () => ({ generateEmbedding: jest.fn().mockResolvedValue(null) }));
jest.mock('../../utils/actionExtractor', () => ({ extractAndSaveActions: jest.fn() }));
jest.mock('../../utils/circuitBreaker', () => ({ geminiCircuitBreaker: { call: (fn, fallback) => fn().catch((e) => { if (fallback) return fallback(); throw e; }) } }));
jest.mock('../../services/sseService', () => ({ pushProgress: jest.fn(), pushComplete: jest.fn(), pushError: jest.fn(), addClient: jest.fn() }));
jest.mock('../../services/storageService', () => ({
  deleteFile: jest.fn(), resolveUploadPath: jest.fn(() => __filename), uploadToCloudinary: jest.fn(),
  deleteFromCloudinary: jest.fn(), downloadFromCloudinary: jest.fn(),
}));
jest.mock('../../services/jobQueue', () => ({ enqueueVideoAnalysis: jest.fn().mockResolvedValue({ jobId: null, queued: false }), getJobStatus: jest.fn() }));

const VideoReflection = require('../../models/VideoReflection');
const { analyzeVideoReflection } = require('../../utils/videoAnalysis');
const { deleteFile } = require('../../services/storageService');
const { enqueueVideoAnalysis } = require('../../services/jobQueue');
const { processVideoJob, hasPlaceholderAnalysis } = require('../../services/videoWorker');
const { retryAnalysis } = require('../../controllers/videoController');

const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const job = (extra = {}) => ({ data: { reflectionId: 'r1', userId: 'u1', filePath: '/tmp/v.webm', mimeType: 'video/webm', ...extra } });

describe('video worker', () => {
  beforeEach(() => jest.clearAllMocks());

  it('marks the video failed, with no placeholder text, when Gemini fails', async () => {
    analyzeVideoReflection.mockRejectedValue(new Error('quota exceeded'));
    await expect(processVideoJob(job())).rejects.toThrow('quota exceeded');
    const updates = VideoReflection.updateOne.mock.calls.map((c) => c[1]);
    expect(updates).toContainEqual({ processingStatus: 'failed' });
    expect(updates.some((u) => u.processingStatus === 'completed')).toBe(false);
    expect(updates.some((u) => typeof u.transcript === 'string')).toBe(false);
  });

  it('saves the analysis as completed when Gemini succeeds', async () => {
    analyzeVideoReflection.mockResolvedValue({ transcript: 'hello', summary: 's', risk_level: 'none' });
    await processVideoJob(job());
    const saved = VideoReflection.updateOne.mock.calls.map((c) => c[1]).find((u) => u.processingStatus === 'completed');
    expect(saved).toMatchObject({ transcript: 'hello', summary: 's' });
  });

  it('keeps the temporary Cloudinary copy while BullMQ still has attempts left', async () => {
    analyzeVideoReflection.mockRejectedValue(new Error('busy'));
    await expect(processVideoJob({ ...job({ isCloudinary: true }), opts: { attempts: 3 }, attemptsMade: 0 })).rejects.toThrow();
    expect(deleteFile).not.toHaveBeenCalled();
    await expect(processVideoJob({ ...job({ isCloudinary: true }), opts: { attempts: 3 }, attemptsMade: 2 })).rejects.toThrow();
    expect(deleteFile).toHaveBeenCalledWith('/tmp/v.webm');
  });

  it('recognises the old placeholder text', () => {
    expect(hasPlaceholderAnalysis({ transcript: '[AI analysis temporarily unavailable. Please retry later.]' })).toBe(true);
    expect(hasPlaceholderAnalysis({ transcript: 'I felt calm today.' })).toBe(false);
    expect(hasPlaceholderAnalysis({})).toBe(false);
  });
});

describe('POST /api/videos/:id/retry-analysis', () => {
  beforeEach(() => jest.clearAllMocks());
  const reflection = (fields) => ({ _id: 'r1', title: 't', note: '', videoUrl: '/uploads/v.webm', ...fields });
  const retry = async (fields) => {
    VideoReflection.findOne.mockResolvedValue(reflection(fields));
    const res = makeRes();
    await retryAnalysis({ params: { id: 'r1' }, userId: 'u1' }, res, jest.fn());
    return res;
  };

  it('retries a video that holds the old placeholder even though it says completed', async () => {
    const res = await retry({ processingStatus: 'completed', transcript: '[AI analysis temporarily unavailable. Please retry later.]' });
    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(enqueueVideoAnalysis).toHaveBeenCalled();
  });

  it('retries a failed video', async () => {
    await retry({ processingStatus: 'failed' });
    expect(enqueueVideoAnalysis).toHaveBeenCalled();
  });

  it('refuses a properly completed video', async () => {
    const res = await retry({ processingStatus: 'completed', transcript: 'I felt calm today.' });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(enqueueVideoAnalysis).not.toHaveBeenCalled();
  });

  it('refuses a video that is processing right now, but allows one stuck for over 15 minutes', async () => {
    let res = await retry({ processingStatus: 'processing', updatedAt: new Date() });
    expect(res.status).toHaveBeenCalledWith(400);
    res = await retry({ processingStatus: 'processing', updatedAt: new Date(Date.now() - 20 * 60 * 1000) });
    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(enqueueVideoAnalysis).toHaveBeenCalledTimes(1);
  });
});

const User = require('../models/User');
const JournalEntry = require('../models/JournalEntry');
const VideoReflection = require('../models/VideoReflection');
const { getQueueMetrics } = require('../services/jobQueue');
const { logSecurityEvent, SecurityEvent } = require('../utils/auditLogger');

// Admin endpoints intentionally never select journal text, summaries,
// transcripts, notes, titles, URLs, or any other user-created content.
async function getOverview(_req, res, next) {
  try {
    const [users, suspendedUsers, journalEntries, videoTotals, failedVideos, recentUsers] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ isSuspended: true }),
      JournalEntry.countDocuments(),
      VideoReflection.aggregate([{ $group: { _id: '$processingStatus', count: { $sum: 1 } } }]),
      VideoReflection.find({ processingStatus: 'failed' })
        .select('_id user processingStatus createdAt updatedAt analysisError')
        .sort({ updatedAt: -1 }).limit(20).lean(),
      User.find({}).select('name email role isSuspended createdAt lastLoginAt')
        .sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    const videos = videoTotals.reduce((result, item) => ({ ...result, [item._id || 'pending']: item.count }), {});
    res.json({
      success: true,
      data: {
        metrics: {
          users,
          suspendedUsers,
          journalEntries,
          videos: {
            total: Object.values(videos).reduce((sum, count) => sum + count, 0),
            pending: videos.pending || 0,
            processing: videos.processing || 0,
            completed: videos.completed || 0,
            failed: videos.failed || 0,
          },
          queue: getQueueMetrics(),
        },
        users: recentUsers,
        failedVideos,
      },
    });
  } catch (error) { next(error); }
}

async function setUserSuspension(req, res, next) {
  try {
    const { suspended } = req.body;
    if (typeof suspended !== 'boolean') {
      return res.status(400).json({ success: false, error: 'suspended must be true or false.' });
    }
    if (String(req.params.id) === String(req.userId)) {
      return res.status(400).json({ success: false, error: 'Administrators cannot suspend their own account.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
    if (user.role === 'admin') {
      return res.status(400).json({ success: false, error: 'Admin accounts cannot be suspended here.' });
    }
    user.isSuspended = suspended;
    await user.save();
    logSecurityEvent({
      event: SecurityEvent.ADMIN_USER_ACCESS_CHANGED,
      userId: req.userId,
      req,
      metadata: { targetUserId: user._id.toString(), suspended },
    });
    res.json({ success: true, data: { id: user._id, isSuspended: user.isSuspended } });
  } catch (error) { next(error); }
}

module.exports = { getOverview, setUserSuspension };

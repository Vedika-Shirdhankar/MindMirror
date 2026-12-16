// tests/unit/accountSecurity.test.js — account deletion needs the password; change password
// refuses accounts without one (security fixes). Models are mocked; nothing touches a database.
jest.mock('../../models/User');
jest.mock('../../utils/auditLogger', () => ({
  logSecurityEvent: jest.fn(),
  SecurityEvent: { ACCOUNT_DELETION: 'ACCOUNT_DELETION_REQUESTED', PASSWORD_CHANGE_FAILURE: 'F', PASSWORD_CHANGE_SUCCESS: 'S' },
}));
const deleteMany = jest.fn().mockResolvedValue({});
for (const m of ['JournalEntry', 'VideoReflection', 'Chat', 'FutureLetter', 'ActionMemory', 'AnchorItem', 'FutureSelfMessage',
  'DayFrameEntry', 'MemoryIndex', 'LifeChapter', 'MemoryReflection']) {
  jest.doMock(`../../models/${m}`, () => ({ deleteMany, find: () => ({ select: async () => [] }) }));
}
jest.mock('../../services/dayframeStorageService', () => ({ deletePages: jest.fn() }));
jest.mock('../../services/futureYouService', () => ({ deleteAllForUser: jest.fn().mockResolvedValue() }));

const User = require('../../models/User');
const { deleteAccount } = require('../../controllers/userController');
const { changePassword } = require('../../controllers/authController');
const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

describe('DELETE /api/users/me needs confirmation', () => {
  beforeEach(() => { jest.clearAllMocks(); User.findByIdAndDelete = jest.fn().mockResolvedValue({}); });
  const pwUser = (ok) => ({ _id: 'u1', email: 'a@example.com', passwordHash: 'hash', comparePassword: jest.fn().mockResolvedValue(ok) });

  it('refuses without a password and deletes nothing', async () => {
    User.findById = jest.fn().mockResolvedValue(pwUser(true));
    const res = makeRes();
    await deleteAccount({ userId: 'u1', body: {} }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(User.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('refuses a wrong password and deletes nothing', async () => {
    User.findById = jest.fn().mockResolvedValue(pwUser(false));
    const res = makeRes();
    await deleteAccount({ userId: 'u1', body: { password: 'wrong' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(User.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('deletes with the right password', async () => {
    const u = pwUser(true);
    User.findById = jest.fn().mockResolvedValue(u);
    const res = makeRes();
    await deleteAccount({ userId: 'u1', body: { password: 'right' } }, res, jest.fn());
    expect(u.comparePassword).toHaveBeenCalledWith('right');
    expect(User.findByIdAndDelete).toHaveBeenCalledWith('u1');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it('Google-only account: needs its email, not any text', async () => {
    User.findById = jest.fn().mockResolvedValue({ _id: 'u2', email: 'g@example.com' });
    let res = makeRes();
    await deleteAccount({ userId: 'u2', body: { password: 'anything' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(User.findByIdAndDelete).not.toHaveBeenCalled();
    res = makeRes();
    await deleteAccount({ userId: 'u2', body: { password: ' G@Example.com ' } }, res, jest.fn());
    expect(User.findByIdAndDelete).toHaveBeenCalledWith('u2');
  });
});

describe('PUT /api/auth/change-password', () => {
  it('Google-only account gets a clear 400 instead of a crash', async () => {
    User.findById = jest.fn().mockResolvedValue({ _id: 'u2', email: 'g@example.com' });
    const res = makeRes(); const next = jest.fn();
    await changePassword({ userId: 'u2', body: { currentPassword: 'x', newPassword: 'longenough1' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();
  });
});

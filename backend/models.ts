import mongoose from 'mongoose';

// NOTE: ids of items embedded inside a workspace must NOT be `unique: true`.
// Mongoose turns that into a collection-wide unique index (e.g. `modules.id`),
// and a second workspace with an empty array would then fail to save.

// Chat Message Schema (used in both global and module chats)
const chatMessageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  role: { type: String, enum: ['user', 'model'], required: true },
  text: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
});

const chatSessionSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  history: [chatMessageSchema],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// File Schema (for uploaded files)
const fileSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: { type: String, required: true },
  size: { type: Number, required: true },
  geminiFileUri: { type: String },
  extractedText: { type: String, default: '' },
  uploadedAt: { type: Date, default: Date.now },
});

// Module Schema
const moduleSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  code: { type: String, required: true },
  color: { type: String, enum: ['blue', 'amber', 'emerald', 'purple', 'rose'], default: 'blue' },
  files: [fileSchema],
  chatHistory: [chatMessageSchema],
  chatSessions: [chatSessionSchema],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Task Schema
const taskSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  done: { type: Boolean, default: false },
  dueDate: { type: String },
  moduleId: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Event Schema
const eventSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  color: { type: String, enum: ['blue', 'amber', 'purple', 'emerald', 'rose'], default: 'blue' },
  description: { type: String },
  reminderMinutes: { type: Number },
  createdAt: { type: Date, default: Date.now },
});

// Weekly timetable slot (repeats every week on dayOfWeek, 0 = Sunday)
const timetableEntrySchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    moduleId: { type: String, required: true },
    kind: { type: String, enum: ['lecture', 'lab', 'tutorial'], default: 'lecture' },
    dayOfWeek: { type: Number, min: 0, max: 6, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    reminderMinutes: { type: Number, default: -1 },
    room: { type: String },
  },
  { _id: false }
);

// Global Chat History Schema
const globalChatSchema = new mongoose.Schema({
  id: { type: String, required: true },
  messages: [chatMessageSchema],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Workspace Schema: all of ONE user's data
const workspaceSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  ownerUserId: { type: String, index: true },
  name: { type: String, default: 'My Workspace' },
  modules: [moduleSchema],
  tasks: [taskSchema],
  events: [eventSchema],
  timetableEntries: [timetableEntrySchema],
  readNotificationIds: [{ type: String }],
  globalChat: globalChatSchema,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// User account (email + password)
const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  passwordHash: { type: String, required: true },
  workspaceId: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now },
  lastLoginAt: { type: Date, default: Date.now },
  // Bumped when the password changes; tokens carrying an older value stop working.
  sessionVersion: { type: Number, default: 0 },
  // SHA-256 of the emailed reset token (the token itself is never stored).
  passwordResetTokenHash: { type: String, index: { sparse: true } },
  passwordResetExpiresAt: { type: Date },
});

// Server-wide settings, e.g. the generated session signing key.
const appSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: String, required: true },
});

export const User = mongoose.model('User', userSchema);
export const AppSetting = mongoose.model('AppSetting', appSettingSchema);
export const Workspace = mongoose.model('Workspace', workspaceSchema);

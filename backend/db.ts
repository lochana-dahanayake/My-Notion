import mongoose from 'mongoose';
import { User, Workspace } from './models.js';

const RETRY_MS = 30_000;

async function syncIndexes() {
  try {
    // Older schema versions declared `unique: true` on ids embedded in a
    // workspace (modules.id, tasks.id, events.id...). MongoDB built those as
    // collection-wide unique indexes, which blocks creating a second workspace.
    // syncIndexes() drops indexes that are no longer in the schema and builds
    // the ones that are.
    const dropped = await Workspace.syncIndexes();
    if (dropped.length > 0) console.log('🧹 Dropped stale workspace indexes:', dropped.join(', '));
    await User.syncIndexes();
  } catch (error) {
    console.warn('⚠️  Index sync failed:', error);
  }
}

/**
 * Connects to MongoDB, retrying every 30 s until it works (e.g. while a paused
 * Atlas cluster resumes), then runs `onConnected` once.
 */
const connectDB = (onConnected?: () => Promise<void> | void) => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('⚠️  MONGODB_URI is not set. Data and sign-in endpoints will return 503 until it is.');
    return;
  }

  const attempt = async () => {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
    } catch (error: any) {
      console.warn(`⚠️  MongoDB connection failed (${error?.message ?? error}). Retrying in ${RETRY_MS / 1000}s.`);
      await mongoose.disconnect().catch(() => undefined);
      setTimeout(attempt, RETRY_MS);
      return;
    }

    console.log('✅ MongoDB connected');
    await syncIndexes();
    try {
      await onConnected?.();
    } catch (error) {
      console.error('❌ Startup step after connecting failed:', error);
    }
  };

  void attempt();
};

export default connectDB;

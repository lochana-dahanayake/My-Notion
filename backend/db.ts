import mongoose from 'mongoose';
import { User, Workspace } from './models.js';

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.warn('⚠️  MONGODB_URI is not set. Data and sign-in endpoints will return 503 until it is.');
    return false;
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    console.log('✅ MongoDB connected');
  } catch (error) {
    console.warn('⚠️  MongoDB connection failed. Data and sign-in endpoints will return 503.');
    console.warn(error);
    return false;
  }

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

  return true;
};

export default connectDB;

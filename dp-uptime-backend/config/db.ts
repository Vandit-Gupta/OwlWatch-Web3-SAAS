import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || '';
const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 3000;

const connectDB = async (): Promise<void> => {
  if (!MONGO_URI) {
    console.error('MONGO_URI environment variable is not set');
    process.exit(1);
  }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      await mongoose.connect(MONGO_URI, {
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      });
      console.log(`MongoDB connected (attempt ${attempt}/${MAX_RETRIES})`);

      mongoose.connection.on('disconnected', () => {
        console.warn('[MongoDB] Connection lost. Mongoose will auto-reconnect.');
      });

      mongoose.connection.on('reconnected', () => {
        console.log('[MongoDB] Reconnected successfully.');
      });

      mongoose.connection.on('error', (err) => {
        console.error('[MongoDB] Connection error:', err.message);
      });

      return;
    } catch (error: any) {
      console.error(`MongoDB connection attempt ${attempt}/${MAX_RETRIES} failed:`, error.message);
      if (attempt < MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      } else {
        console.error('All MongoDB connection attempts failed. Exiting.');
        process.exit(1);
      }
    }
  }
};

export default connectDB;

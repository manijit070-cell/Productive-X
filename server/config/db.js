const mongoose = require('mongoose');

let cachedPromise = null;
let listenersAttached = false;

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  // Clear stale cached promise if a prior connection dropped or closed
  if (mongoose.connection.readyState === 0 || mongoose.connection.readyState === 3) {
    cachedPromise = null;
  }

  if (!process.env.MONGO_URI) {
    console.error('Error connecting to MongoDB: MONGO_URI is not defined');
    return null;
  }

  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on('disconnected', () => {
      cachedPromise = null;
    });
    mongoose.connection.on('error', () => {
      cachedPromise = null;
    });
  }

  if (!cachedPromise) {
    cachedPromise = mongoose.connect(process.env.MONGO_URI)
      .then((conn) => {
        console.log(`MongoDB Connected: ${conn.connection.host}`);
        return conn;
      })
      .catch((error) => {
        cachedPromise = null;
        console.error(`Error connecting to MongoDB: ${error.message}`);
        return null;
      });
  }

  return cachedPromise;
};

module.exports = connectDB;

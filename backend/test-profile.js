import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

mongoose.connect(process.env.MONGO_URI).then(async () => {
  const User = (await import('./models/User.js')).default;
  const Profile = (await import('./models/Profile.js')).default;
  
  const targetId = '6a1060b4c74770bc500403c9'; // The ID in the screenshot
  const query = { $or: [{ vanityUrl: targetId }, { user: targetId }] };
  const profile = await Profile.findOne(query).populate('user');
  console.log('Profile found:', profile ? profile.user.firstName + ' ' + profile.user.lastName : 'null');
  process.exit(0);
});

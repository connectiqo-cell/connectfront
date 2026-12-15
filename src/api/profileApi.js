import { decode } from 'base64-arraybuffer';
import { supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseErrorHandler';

// Every mentor_profiles column `anon`/`authenticated` may read. The table has
// no blanket SELECT grant any more (bank_account, ifsc, upi_id,
// account_holder_name and the razorpay/kyc columns are service-role only --
// see 20261213000000_protect_mentor_payout_columns.sql), so `select('*')` or a
// bare `.select()` now fails outright with "permission denied". Name columns.
const MENTOR_PUBLIC_COLUMNS =
  'id, specialization, bio, experience_years, price_per_hour, rating, total_sessions, ' +
  'unlock_price, category, cover_image_url, location, website, linkedin_url, x_url, ' +
  'instagram_url, youtube_url, skills, mentor_frozen, mentor_frozen_until, ' +
  'mentor_freeze_reason, profile_completeness';

export const profileApi = {
  getProfile: async (userId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, name, avatar_url, email, role, username')
        .eq('id', userId)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  // phone is write-as-normal: only reading it broadly is restricted, and a
  // creator's own number is read back through the get_my_phone() RPC.
  updateProfile: async ({ userId, name, avatarUrl, username, phone }) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          ...(name && { name }),
          ...(avatarUrl && { avatar_url: avatarUrl }),
          ...(username && { username }),
          ...(phone !== undefined && { phone: phone || null }),
        })
        .eq('id', userId)
        // Explicit columns, never a bare select(): returning the whole row
        // would pull the restricted phone column back out.
        .select('id, name, username, avatar_url, email, role')
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getMentorProfile: async (mentorId) => {
    try {
      const { data, error } = await supabase
        .from('mentor_profiles')
        .select(MENTOR_PUBLIC_COLUMNS)
        .eq('id', mentorId)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Public reviews for a mentor (RLS allows read). */
  getReviewsForMentor: async (mentorId, { limit = 40 } = {}) => {
    try {
      const { data, error } = await supabase
        .from('reviews')
        .select(`
          id,
          rating,
          comment,
          created_at,
          profiles:learner_id (name, avatar_url)
        `)
        .eq('mentor_id', mentorId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return data || [];
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateMentorProfile: async ({
    userId,
    specialization,
    bio,
    experienceYears,
    pricePerHour,
    coverImageUrl,
    category,
    location,
    website,
    youtubeUrl,
    instagramUrl,
    xUrl,
    linkedinUrl,
    skills,
  }) => {
    try {
      const updates = {
        id: userId,
        specialization: specialization || '',
        bio: bio || '',
        experience_years: experienceYears ?? 0,
        price_per_hour: pricePerHour ?? 0,
      };
      if (coverImageUrl !== undefined) updates.cover_image_url = coverImageUrl;
      if (category !== undefined) updates.category = category || '';
      if (location !== undefined) updates.location = location || null;
      if (website !== undefined) updates.website = website || null;
      if (youtubeUrl !== undefined) updates.youtube_url = youtubeUrl || null;
      if (instagramUrl !== undefined) updates.instagram_url = instagramUrl || null;
      if (xUrl !== undefined) updates.x_url = xUrl || null;
      if (linkedinUrl !== undefined) updates.linkedin_url = linkedinUrl || null;
      if (skills !== undefined) updates.skills = skills;

      const { data, error } = await supabase
        .from('mentor_profiles')
        .upsert(updates, { onConflict: 'id' })
        .select(MENTOR_PUBLIC_COLUMNS)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getLearnerProfile: async (learnerId) => {
    try {
      const { data, error } = await supabase
        .from('learner_profiles')
        .select('id, bio, interests')
        .eq('id', learnerId)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateLearnerProfile: async ({ userId, bio, interests }) => {
    try {
      const { data, error } = await supabase
        .from('learner_profiles')
        .upsert({
          id: userId,
          bio: bio || '',
          interests: interests ?? [],
        }, { onConflict: 'id' })
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  uploadAvatar: async ({ userId, base64, mimeType, fileName }) => {
    try {
      const fileExt = (fileName || 'avatar.jpg').split('.').pop();
      const filePath = `${userId}/avatar.${fileExt}`;

      // Decode base64 → ArrayBuffer (pure JS, no fetch — works on Android)
      const arrayBuffer = decode(base64);

      const { error: uploadError } = await supabase.storage
        .from('connectiqo_avatar')
        .upload(filePath, arrayBuffer, {
          contentType: mimeType || 'image/jpeg',
          upsert: true,
        });

      if (uploadError) throw uploadError;

      // Get public URL with cache-bust timestamp
      const { data } = supabase.storage.from('connectiqo_avatar').getPublicUrl(filePath);
      const avatarUrl = `${data.publicUrl}?t=${Date.now()}`;

      // Update profiles table with timestamped URL so refreshProfile loads the fresh image
      const { data: updated, error: profileError } = await supabase
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('id', userId)
        .select('avatar_url')
        .single();

      if (profileError) {
        console.error('❌ profiles update error:', profileError);
        throw profileError;
      }

      return avatarUrl;
    } catch (error) {
      console.error('uploadAvatar error:', error);
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  uploadCoverImage: async ({ userId, base64, mimeType, fileName }) => {
    try {
      const fileExt = (fileName || 'cover.jpg').split('.').pop();
      const filePath = `${userId}/cover.${fileExt}`;
      const arrayBuffer = decode(base64);

      const { error: uploadError } = await supabase.storage
        .from('cover_image')
        .upload(filePath, arrayBuffer, {
          contentType: mimeType || 'image/jpeg',
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from('cover_image').getPublicUrl(filePath);
      const coverUrl = `${data.publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabase
        .from('mentor_profiles')
        .update({ cover_image_url: coverUrl })
        .eq('id', userId);

      if (updateError) throw updateError;
      return coverUrl;
    } catch (error) {
      console.error('[uploadCoverImage]', error?.message || error);
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  removeCoverImage: async ({ userId }) => {
    try {
      const { error } = await supabase
        .from('mentor_profiles')
        .update({ cover_image_url: null })
        .eq('id', userId);
      if (error) throw error;

      await supabase.storage
        .from('cover_image')
        .remove(['jpg', 'jpeg', 'png', 'webp'].map(ext => `${userId}/cover.${ext}`))
        .catch(() => undefined);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  createMentorProfile: async (userId) => {
    try {
      const { data, error } = await supabase
        .from('mentor_profiles')
        .upsert({
          id: userId,
          specialization: '',
          bio: '',
          experience_years: 0,
          price_per_hour: 0,
          rating: 0,
          total_sessions: 0,
          category: '',
        }, { onConflict: 'id' })
        .select(MENTOR_PUBLIC_COLUMNS)
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  createLearnerProfile: async (userId) => {
    try {
      const { data, error } = await supabase
        .from('learner_profiles')
        .upsert({
          id: userId,
          bio: '',
          interests: [],
        }, { onConflict: 'id' })
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateMentorCategory: async (mentorId, category) => {
    try {
      const { data, error } = await supabase
        .from('mentor_profiles')
        .update({ category })
        .eq('id', mentorId)
        .select(MENTOR_PUBLIC_COLUMNS)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};

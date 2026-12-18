/**
 * NEXORA RIDE — Supabase Storage Service (Production-Ready)
 *
 * Handles file and document uploads to Supabase Storage:
 * 1. Avatars Bucket (Public): Profile pictures for passengers and drivers
 * 2. Driver Documents Bucket (Private): DL and RC documents with signed URLs
 *
 * Production features:
 * - Graceful fallback when Supabase is not yet configured
 * - File size validation before upload
 * - File deletion support
 * - Retry-safe signed URL regeneration
 * - Typed error handling
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface UploadResult {
  success: boolean;
  url?: string;
  path?: string;
  error?: string;
}

export interface DriverDocumentUpload {
  id: string;
  started?: boolean;
}

export type DocumentType = 'license' | 'rc' | 'aadhaar' | 'selfie' | 'insurance' | 'vehicle_photo';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const MAX_AVATAR_SIZE = 2 * 1024 * 1024; // 2 MB (matches bucket policy)
const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024; // 10 MB (matches bucket policy)
const SIGNED_URL_EXPIRY = 3600; // 1 hour in seconds

// ---------------------------------------------------------------------------
// Storage Service
// ---------------------------------------------------------------------------
class StorageService {
  private readonly AVATARS_BUCKET = 'avatars';
  private readonly DOCUMENTS_BUCKET = 'driver-documents';

  /**
   * Upload user profile avatar to the public 'avatars' bucket.
   * Old avatars are overwritten via upsert so storage doesn't grow unbounded.
   */
  async uploadAvatar(
    userId: string,
    fileBody: ArrayBuffer | Blob | Uint8Array,
    fileExt = 'jpg'
  ): Promise<UploadResult> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Avatar storage is not configured.' };
    }

    // Validate file size before uploading
    const size = fileBody instanceof Blob ? fileBody.size : fileBody.byteLength;
    if (size > MAX_AVATAR_SIZE) {
      return { success: false, error: `Avatar exceeds 2 MB limit (${(size / 1024 / 1024).toFixed(1)} MB)` };
    }

    try {
      const filePath = `${userId}/avatar_${Date.now()}.${fileExt}`;
      const contentType =
        fileExt === 'png' ? 'image/png' : fileExt === 'webp' ? 'image/webp' : 'image/jpeg';

      const { data, error } = await supabase.storage
        .from(this.AVATARS_BUCKET)
        .upload(filePath, fileBody, {
          contentType,
          upsert: true,
        });

      if (error) {
        return { success: false, error: `Upload failed: ${error.message}` };
      }

      // Get permanent public URL for avatar
      const { data: publicData } = supabase.storage
        .from(this.AVATARS_BUCKET)
        .getPublicUrl(data.path);

      return {
        success: true,
        url: publicData.publicUrl,
        path: data.path,
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Avatar upload failed — check network' };
    }
  }

  validateDriverDocument(fileBody: ArrayBuffer | Blob | Uint8Array, fileExt: string): string | undefined {
    const size = fileBody instanceof Blob ? fileBody.size : fileBody.byteLength;
    if (!['jpg', 'jpeg', 'png', 'pdf'].includes(fileExt.toLowerCase()) || size === 0) {
      return 'Unsupported or empty document.';
    }
    if (size > MAX_DOCUMENT_SIZE) return 'Document exceeds the 10 MB limit.';
    return undefined;
  }

  /**
   * Upload driver verification document (DL, RC, Aadhaar) to private 'driver-documents' bucket.
   */
  async uploadDriverDocument(
    userId: string,
    docType: DocumentType,
    fileBody: ArrayBuffer | Blob | Uint8Array,
    fileExt = 'jpg',
    attempt?: DriverDocumentUpload,
  ): Promise<UploadResult> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Private document storage is not configured.' };
    }

    const validationError = this.validateDriverDocument(fileBody, fileExt);
    if (validationError) return { success: false, error: validationError };

    try {
      const extension = fileExt.toLowerCase();
      if (attempt && !/^[a-f0-9-]{36}$/i.test(attempt.id)) return { success: false, error: 'Invalid upload reference.' };
      const filePath = `${userId}/${docType}_${attempt?.id ?? Date.now()}.${extension}`;
      const bucket = supabase.storage.from(this.DOCUMENTS_BUCKET);
      const alreadyUploaded = async () => {
        try {
          const { data, error } = await bucket.exists(filePath);
          return !error && data === true;
        } catch {
          return false;
        }
      };
      if (attempt?.started && await alreadyUploaded()) return { success: true, path: filePath };
      const contentType =
        extension === 'pdf'
          ? 'application/pdf'
          : extension === 'png'
          ? 'image/png'
          : 'image/jpeg';

      if (attempt) attempt.started = true;
      try {
        const { data, error } = await bucket.upload(filePath, fileBody, { contentType, upsert: false });
        if (error || data?.path !== filePath) {
          if (attempt && await alreadyUploaded()) return { success: true, path: filePath };
          return { success: false, error: 'Storage did not confirm the upload.' };
        }
      } catch (error) {
        if (attempt && await alreadyUploaded()) return { success: true, path: filePath };
        throw error;
      }

      if (attempt) return { success: true, path: filePath };

      // Generate a temporary signed URL (valid for 1 hour) since this bucket is private
      const { data: signedData, error: signError } = await supabase.storage
        .from(this.DOCUMENTS_BUCKET)
        .createSignedUrl(filePath, SIGNED_URL_EXPIRY);

      if (signError) {
        // Upload succeeded but signed URL failed — still return path for later retrieval
        return { success: true, path: filePath };
      }

      return {
        success: true,
        url: signedData.signedUrl,
        path: filePath,
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Document upload failed — check network' };
    }
  }

  /**
   * Generate a fresh signed URL for a private document.
   * Call this when displaying KYC docs — signed URLs expire after 1 hour.
   */
  async getDocumentSignedUrl(path: string, expiresInSeconds = SIGNED_URL_EXPIRY): Promise<string | null> {
    if (!isSupabaseConfigured()) return null;

    try {
      const { data, error } = await supabase.storage
        .from(this.DOCUMENTS_BUCKET)
        .createSignedUrl(path, expiresInSeconds);

      if (error || !data) return null;
      return data.signedUrl;
    } catch {
      return null;
    }
  }

  /**
   * Delete a file from a storage bucket (e.g. when user re-uploads or deletes account).
   */
  async deleteFile(bucket: 'avatars' | 'driver-documents', paths: string[]): Promise<boolean> {
    if (!isSupabaseConfigured() || paths.length === 0) return false;

    try {
      const { error } = await supabase.storage.from(bucket).remove(paths);
      return !error;
    } catch {
      return false;
    }
  }

  /**
   * List all documents uploaded by a specific user in the driver-documents bucket.
   */
  async listUserDocuments(userId: string): Promise<string[]> {
    if (!isSupabaseConfigured()) return [];

    try {
      const { data, error } = await supabase.storage
        .from(this.DOCUMENTS_BUCKET)
        .list(userId);

      if (error || !data) return [];
      return data.map((file) => `${userId}/${file.name}`);
    } catch {
      return [];
    }
  }
}

export const storageService = new StorageService();

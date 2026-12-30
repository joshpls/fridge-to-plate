import sharp from 'sharp';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs/promises';

// Base directory for all user-uploaded images. Recipe photos live under
// `recipes/YYYY/MM/`, review photos under `reviews/{commentId}/`.
export const uploadBaseDir = path.join(process.cwd(), 'public/uploads');

export interface SavedImage {
    /** Public URL path, e.g. `/uploads/reviews/{commentId}/abc123.webp` */
    url: string;
    /** Absolute path of the file on disk */
    filePath: string;
}

/**
 * Compresses an image buffer with Sharp (resize inside 1200x1200 without
 * enlargement, WebP quality 80) and writes it to `public/uploads/{subDir}`
 * with a random 16-byte hex filename.
 */
export const compressAndSaveImage = async (buffer: Buffer, subDir: string): Promise<SavedImage> => {
    const fullSubDir = path.join(uploadBaseDir, subDir);
    await fs.mkdir(fullSubDir, { recursive: true });

    const randomName = `${crypto.randomBytes(16).toString('hex')}.webp`;
    const filePath = path.join(fullSubDir, randomName);

    await sharp(buffer)
        .resize({
            width: 1200,
            height: 1200,
            fit: 'inside',
            withoutEnlargement: true
        })
        .webp({ quality: 80 })
        .toFile(filePath);

    return {
        url: `/uploads/${subDir}/${randomName}`.replace(/\\/g, '/'),
        filePath
    };
};

/**
 * Deletes a previously saved upload file. Accepts public URLs like
 * `/uploads/recipes/2024/01/abc.webp` or `/uploads/reviews/{id}/abc.webp`
 * and preserves nested subdirectories.
 */
export const deleteLocalFile = async (imageUrl?: string | null) => {
    if (!imageUrl || !imageUrl.startsWith('/uploads/')) return;
    try {
        const relativePath = imageUrl.replace(/^\/uploads\//, '');
        const filePath = path.join(uploadBaseDir, relativePath);
        await fs.unlink(filePath);

        // Remove the folder if it just became empty (e.g. a review photo dir
        // once its last image is deleted). Never remove the upload base itself.
        const parentDir = path.dirname(filePath);
        if (parentDir !== uploadBaseDir) {
            await fs.rmdir(parentDir).catch((err: any) => {
                if (err.code !== 'ENOENT' && err.code !== 'ENOTEMPTY') {
                    console.error('Failed to clean up empty image directory:', err);
                }
            });
        }
    } catch (err: any) {
        if (err.code !== 'ENOENT') console.error('Failed to delete uploaded image:', err);
    }
};
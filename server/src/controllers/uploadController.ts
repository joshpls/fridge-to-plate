import type { Request, Response } from 'express';
import path from 'path';
import { compressAndSaveImage, deleteLocalFile } from '../services/imageService.js';
import type { AuthRequest } from '../middleware/authMiddleware.js';

export const uploadImage = async (req: AuthRequest, res: Response) => {
    try {
        if (!req.file) {
            return res.status(400).json({ status: 'error', message: 'No file uploaded' });
        }

        // Organize by Year/Month subdirectories
        const now = new Date();
        const year = now.getFullYear().toString();
        const month = (now.getMonth() + 1).toString().padStart(2, '0');

        const subDir = path.join('recipes', year, month);
        const { url } = await compressAndSaveImage(req.file.buffer, subDir);

        return res.status(200).json({ status: 'success', imageUrl: url });

    } catch (error) {
        console.error('Image processing error:', error);
        return res.status(500).json({ status: 'error', message: 'Failed to process image' });
    }
};

export const deleteImage = async (req: AuthRequest, res: Response) => {
    try {
        const { imageUrl } = req.body;
        if (!imageUrl || !imageUrl.startsWith('/uploads/')) {
            return res.status(400).json({ status: 'error', message: 'Invalid image URL' });
        }

        await deleteLocalFile(imageUrl);
        return res.status(200).json({ status: 'success', message: 'File deleted' });
    } catch (error: any) {
        if (error.code === 'ENOENT') {
            return res.status(200).json({ status: 'success', message: 'File already deleted' });
        }
        console.error('File deletion error:', error);
        return res.status(500).json({ status: 'error', message: 'Failed to delete image' });
    }
};

// Re-exported for backwards compatibility (existing imports reference it here)
export { deleteLocalFile };
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { MAX_REVIEW_IMAGES } from '../services/reviewImageService.js';

const storage = multer.memoryStorage();
const upload = multer({ 
    storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB max upload limit
});

// Review comments accept multiple photos (field name "images").
const reviewUpload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024, files: MAX_REVIEW_IMAGES },
    fileFilter: (req, file, cb) => {
        if (file.mimetype?.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files can be attached to reviews'));
        }
    }
});

const handleMulterError = (err: any, res: Response, next: NextFunction, options: { nonMulterStatus?: number; reviewMode?: boolean } = {}) => {
    if (err instanceof multer.MulterError) {
        // Catch the specific file size limit error
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ 
                status: 'error', 
                message: 'Image size exceeds the 10MB limit. Please choose a smaller file.' 
            });
        }
        // Catch any other multer errors (e.g., too many files, unexpected field).
        // Only the review uploader has a photo-count limit message; the single
        // recipe uploader falls back to the generic multer error text.
        const isReviewLimitError = options.reviewMode
            && (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE');
        return res.status(400).json({ 
            status: 'error', 
            message: isReviewLimitError
                ? `You can attach up to ${MAX_REVIEW_IMAGES} photos per review.`
                : err.message 
        });
    } else if (err) {
        // Catch any non-multer errors (e.g., our fileFilter rejection)
        return res.status(options.nonMulterStatus ?? 500).json({ 
            status: 'error', 
            message: err.message || 'An unknown error occurred during upload.' 
        });
    }

    // If no errors, proceed to the controller
    next();
};

export const handleUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single('image')(req, res, (err) => handleMulterError(err, res, next));
};

/**
 * Optional multipart handling for review creation. JSON requests (the
 * historical comment payload) pass through untouched; multipart requests are
 * parsed with up to MAX_REVIEW_IMAGES images of 10MB each.
 */
export const handleReviewUpload = (req: Request, res: Response, next: NextFunction) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
        return next();
    }

    reviewUpload.array('images', MAX_REVIEW_IMAGES)(req, res, (err) =>
        handleMulterError(err, res, next, { nonMulterStatus: 400, reviewMode: true })
    );
};
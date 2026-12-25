import React from 'react';
import { extractFileId, getCleanImageUrl, isGoogleHostedUrl } from '../lib/utils';

/**
 * Plays an item's video. Google Drive answers 403 to a <video> on any other site (tested 24 Dec 2026),
 * so a Drive clip uses Drive's own embedded player; anything else is a plain <video>.
 */
export const ItemVideo: React.FC<React.VideoHTMLAttributes<HTMLVideoElement> & { src: string; embedClassName?: string }> = ({
    src, embedClassName = 'w-[min(90vw,160vh)] aspect-video rounded-2xl', ...video
}) => {
    const driveId = isGoogleHostedUrl(src) ? extractFileId(src) : null;
    if (!driveId) return <video src={getCleanImageUrl(src) || src} {...video} />;
    return (
        <iframe
            src={`https://drive.google.com/file/d/${driveId}/preview`}
            title={video['aria-label'] || 'Video'}
            allow="autoplay; fullscreen"
            allowFullScreen
            className={`border-0 ${embedClassName}`}
        />
    );
};

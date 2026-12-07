import { useEffect, useId, useRef, useState } from 'react';
import { useStoredPreview } from './EditorThumbnails';
import { getActiveCrop } from './editorUtils';

const OverviewFrame = ({ photo, original, onSelect }) => {
    const clipId = useId();
    const ref = useRef(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                setVisible(true);
                observer.disconnect();
            }
        }, { rootMargin: '150px' });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);
    const stored = useStoredPreview(photo.id, 'small', visible && photo.source === 'server');
    const preview = photo.source === 'server' ? stored : photo.preview;
    const crop = original ? null : getActiveCrop(photo);
    const rotation = original ? 0 : ((photo.rotation || 0) % 360 + 360) % 360;
    const rotated = rotation === 90 || rotation === 270;
    const width = photo.result?.width || 1;
    const height = photo.result?.height || 1;
    return <button ref={ref} type="button" onClick={onSelect} className="min-w-0 rounded-lg p-2 text-left hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#274C77]">
        <div className="flex h-44 items-center justify-center rounded-md bg-slate-200/60 p-2">
            {preview && crop ? <svg viewBox={`0 0 ${crop.width} ${crop.height}`} className="h-full w-full" aria-label={photo.name}>
                <defs>
                    <clipPath id={clipId}>
                        <rect width={crop.width} height={crop.height} />
                    </clipPath>
                </defs>
                <rect width={crop.width} height={crop.height} fill="white" />
                <g clipPath={`url(#${clipId})`}>
                <g transform={`translate(${-crop.x} ${-crop.y})`}>
                    <g transform={`translate(${width / 2} ${height / 2}) rotate(${rotation})`}>
                        <image href={preview} x={-(rotated ? height : width) / 2} y={-(rotated ? width : height) / 2} width={rotated ? height : width} height={rotated ? width : height} preserveAspectRatio="none" />
                    </g>
                </g>
                </g>
            </svg> : preview ? <img src={preview} alt="" className="h-full w-full object-contain" /> : <i className="bi bi-arrow-repeat animate-spin text-slate-400" />}
        </div>
        <div className="mt-1 truncate text-xs text-slate-600" title={photo.name}>{photo.name || photo.file?.name}</div>
        {!original && !crop && <div className="text-[10px] text-slate-400">Кадр ещё готовится</div>}
    </button>;
};

export const EditorOverview = ({ photos, original, onSelect }) => <div className="grid grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
    {photos.map(photo => <OverviewFrame key={photo.id} photo={photo} original={original} onSelect={() => onSelect(photo.id)} />)}
</div>;

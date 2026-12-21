import { useEffect, useRef, useState } from 'react';

import type { ExportSource, RenderSettings, StillImageFormat } from './dualMapExport';
import {
  getAvailableExportKindsFromLayers,
  getDefaultExportKinds,
  type BaseProduct,
  type ExportKind,
} from './dualMapViewerShared';
import { isWmsCorsBlocked, WMS_TIME_UNAVAILABLE } from './exportErrors';
import type { Translator } from './i18n';
import { loadExport } from './loadExport';

/** The still export: what the window offers, its previews, and the download itself. */
export function useExportModal(options: {
  baseProduct: BaseProduct;
  buildBaseExportOptions: () => (ExportSource & { currentTime: string }) | null;
  isExportModalOpen: boolean;
  isNightFallbackActive: boolean;
  renderedLayers: RenderSettings['activeLayers'];
  setErrorMessage: (message: string | null) => void;
  setIsExportModalOpen: (open: boolean) => void;
  t: Translator;
}) {
  const {
    baseProduct,
    buildBaseExportOptions,
    isExportModalOpen,
    isNightFallbackActive,
    renderedLayers,
    setErrorMessage,
    setIsExportModalOpen,
    t,
  } = options;

  const [isExporting, setIsExporting] = useState(false);
  const [selectedExports, setSelectedExports] = useState<Record<ExportKind, boolean>>({
    vis: true,
    rgb: true,
    ir: false,
    hd: false,
    sandwich: false,
    hybrid: false,
    fog: false,
  });
  const [exportFormat, setExportFormat] = useState<StillImageFormat>('png');
  const [exportResolution, setExportResolution] = useState<1920 | 2560 | 4096>(4096);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [previewImages, setPreviewImages] = useState<Partial<Record<ExportKind, string>>>({});
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const availableExportKinds: ExportKind[] = getAvailableExportKindsFromLayers(renderedLayers, baseProduct);
  const selectedExportKinds = availableExportKinds.filter((kind) => selectedExports[kind]);

  // From the ref, not this render's state: a load that started before a close and a reopen would
  // otherwise revoke the previews of its own render and leak the newer ones.
  const revokePreviewImages = () => {
    Object.values(previewImagesRef.current).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
  };

  const loadDownloadPreviews = async () => {
    const base = buildBaseExportOptions();
    if (!base || availableExportKinds.length === 0) return;
    setIsPreviewLoading(true);

    try {
      const { generateExportPreviews } = await loadExport();
      const results = await generateExportPreviews({ ...base, requestedKinds: availableExportKinds });
      // Closed while they were drawn: nobody will see them (rule 12).
      if (!isExportModalOpenRef.current) {
        results.forEach(({ url }) => URL.revokeObjectURL(url));
        return;
      }
      revokePreviewImages();
      const next: Partial<Record<ExportKind, string>> = {};
      results.forEach(({ kind, url }) => {
        next[kind] = url;
      });
      setPreviewImages(next);
    } catch (err) {
      console.error('Preview generation failed:', err);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const openExportModal = () => {
    const defaultKinds = getDefaultExportKinds(renderedLayers, isNightFallbackActive, baseProduct);
    const nextSelection: Record<ExportKind, boolean> = {
      vis: defaultKinds.includes('vis'),
      rgb: defaultKinds.includes('rgb'),
      ir: defaultKinds.includes('ir'),
      hd: defaultKinds.includes('hd'),
      sandwich: defaultKinds.includes('sandwich'),
      hybrid: defaultKinds.includes('hybrid'),
      fog: defaultKinds.includes('fog'),
    };
    setSelectedExports(nextSelection);
    setPreviewImages({});
    setIsExportModalOpen(true);
    void loadDownloadPreviews();
  };

  const closeExportModal = () => setIsExportModalOpen(false);

  // However the export closes (its button, Escape, a click outside, a finished download), its
  // previews are released then, not at the next opening (FCT-08 in the audit, rule 12). The state
  // keeps the dead URLs until the next opening clears it: nothing shows them meanwhile. Revoking
  // one twice is harmless.
  const isExportModalOpenRef = useRef(isExportModalOpen);
  const previewImagesRef = useRef(previewImages);
  useEffect(() => {
    previewImagesRef.current = previewImages;
  }, [previewImages]);
  useEffect(() => {
    isExportModalOpenRef.current = isExportModalOpen;
    if (isExportModalOpen) return;
    Object.values(previewImagesRef.current).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
  }, [isExportModalOpen]);

  const downloadPack = async (requestedKinds: ExportKind[]) => {
    const base = buildBaseExportOptions();
    if (!base) return;
    if (requestedKinds.length === 0) return;
    setErrorMessage(null);
    setIsExporting(true);
    setDownloadProgress(0);

    try {
      const { downloadSatellitePack } = await loadExport();
      await downloadSatellitePack({
        ...base,
        requestedKinds,
        imageFormat: exportFormat,
        maxDimension: exportResolution,
        onProgress: setDownloadProgress,
      });
    } catch (err) {
      console.error('Export failed:', err);
      const isTimeUnavailable = err instanceof Error && err.message === WMS_TIME_UNAVAILABLE;
      setErrorMessage(
        isWmsCorsBlocked(err) ? t('exportCorsBlocked')
          : isTimeUnavailable ? t('exportTimeUnavailable') : t('exportFailedAlert'),
      );
    } finally {
      setIsExporting(false);
    }
  };

  return {
    availableExportKinds,
    closeExportModal,
    downloadPack,
    downloadProgress,
    exportFormat,
    exportResolution,
    isExporting,
    isPreviewLoading,
    openExportModal,
    previewImages,
    selectedExportKinds,
    selectedExports,
    setExportFormat,
    setExportResolution,
    setSelectedExports,
  };
}

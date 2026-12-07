/**
 * A QR camera for a page in a browser or a web view: the `renderCamera` that `QRScanner` takes, for apps whose
 * interface is a web page (rKeyChat's phone app shows its page in a web view, so `expo-camera` cannot draw inside it).
 * The camera through `getUserMedia`, a frame read a few times a second with jsQR (pure JS: no BarcodeDetector in
 * WebKit). Staged here; it belongs in PearKit beside QRScanner.
 *
 * - `hasWebCamera()`: whether this page can ask for a camera at all (a secure page with mediaDevices).
 * - `useWebCameraPermission()`: QRScanner's `permission`, from the first attempt to open the camera.
 * - `WebQRCamera`: the moving picture filling the frame, reporting each code it reads while `active`.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import jsQR from 'jsqr';
import type { QRCameraPermission, QRCameraProps } from './QRScanner';

export function hasWebCamera(): boolean {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** One stream for the scanner's life, opened when it is asked for, stopped on unmount. */
function useStream(facing: 'back' | 'front', want: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [refused, setRefused] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!want || !hasWebCamera()) return;
    let gone = false;
    let got: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing === 'back' ? 'environment' : 'user' }, audio: false })
      .then((s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        got = s;
        setRefused(false);
        setStream(s);
      })
      .catch(() => !gone && setRefused(true));
    return () => {
      gone = true;
      got?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
  }, [facing, want, tries]);
  return { stream, refused, retry: useCallback(() => setTries((n) => n + 1), []) };
}

/**
 * The camera for QRScanner, and its permission, as one: `permission` is granted until a refusal is seen (the page
 * cannot know before it asks), then "Allow the camera" asks again.
 */
export function useWebQRCamera(facing: 'back' | 'front' = 'back', want = true) {
  const { stream, refused, retry } = useStream(facing, want);
  const permission: QRCameraPermission = { granted: !refused, canAskAgain: true, ask: retry };
  const renderCamera = useCallback((p: QRCameraProps) => <WebQRCamera {...p} stream={stream} />, [stream]);
  return { permission, renderCamera };
}

export function WebQRCamera({ active, onScan, stream }: QRCameraProps & { stream: MediaStream | null }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const report = useRef(onScan);
  report.current = onScan;
  useEffect(() => {
    const v = video.current;
    if (!v || !stream) return;
    v.srcObject = stream;
    void v.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    if (!active || !stream) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const t = setInterval(() => {
      const v = video.current;
      if (!ctx || !v || v.readyState < 2 || !v.videoWidth) return;
      // a third of a 1080p frame is plenty for a code held up to the camera, and keeps each read quick
      const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (code?.data) report.current(code.data);
    }, 200);
    return () => clearInterval(t);
  }, [active, stream]);
  return (
    <View className="absolute inset-0 bg-black">
      {React.createElement('video', {
        ref: video,
        muted: true,
        playsInline: true,
        autoPlay: true,
        'aria-label': 'Camera',
        style: { width: '100%', height: '100%', objectFit: 'cover' },
      })}
    </View>
  );
}

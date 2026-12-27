'use client';
import { parseLabelCode } from '@storage/api';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

/** Wide enough to read a 2-inch label held a hand's length away, small enough for an old phone. */
const MAX_WIDTH = 800;
const SCAN_EVERY_MS = 150;

function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError')
    return 'The camera is blocked. Allow it for this site in your browser, or type the code.';
  if (name === 'NotFoundError') return 'No camera found here. Type the code instead.';
  return 'The camera did not start. Try again, or type the code.';
}

/** Shows the camera until it sees one of our labels. Mount it to start, unmount it to stop. */
export function LabelScanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const found = useEffectEvent(onCode);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    async function start() {
      const [{ default: jsQR }, camera] = await Promise.all([
        import('jsqr'),
        // The back camera on a phone; whichever there is on a laptop.
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 } },
        }),
      ]);
      stream = camera;
      const view = video.current;
      if (stopped || !view) return stop();
      view.srcObject = camera;
      await view.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('No canvas');

      const look = () => {
        if (stopped) return;
        if (view.videoWidth > 0) {
          const scale = Math.min(1, MAX_WIDTH / view.videoWidth);
          canvas.width = Math.round(view.videoWidth * scale);
          canvas.height = Math.round(view.videoHeight * scale);
          context.drawImage(view, 0, 0, canvas.width, canvas.height);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
          const code = qr?.data ? parseLabelCode(qr.data) : null;
          if (code) {
            stop();
            found(code);
            return;
          }
          if (qr?.data) setMessage('That is not one of our labels.');
        }
        timer = setTimeout(look, SCAN_EVERY_MS);
      };
      look();
    }

    start().catch((e: unknown) => {
      if (!stopped) {
        setFailed(true);
        setMessage(cameraProblem(e));
      }
      stop();
    });
    return stop;
  }, []);

  return (
    <div className="basis-full">
      {!failed && (
        <video
          ref={video}
          muted
          playsInline
          aria-label="Camera"
          className="aspect-square w-full max-w-80 rounded-lg bg-ink object-cover"
        />
      )}
      <p role={message ? 'alert' : undefined} className={message ? 'text-danger' : 'text-muted'}>
        {message ?? 'Hold the QR code in front of the camera.'}
      </p>
    </div>
  );
}

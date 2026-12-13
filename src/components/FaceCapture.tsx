import { useEffect, useRef, useState } from "react";
import { Loader2, Camera, ScanFace, XCircle } from "lucide-react";

type Phase = "idle" | "loading-models" | "starting-camera" | "ready" | "scanning" | "error";

type Props = {
  onDescriptor: (descriptor: number[]) => void | Promise<void>;
  onCancel?: () => void;
  busy?: boolean;
  autoStart?: boolean;
  ctaLabel?: string;
  /** When true, captures automatically once a face is detected (login mode). */
  autoCapture?: boolean;
};

const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model";

// Lazy singleton so models load only once per session.
let faceapiPromise: Promise<typeof import("@vladmandic/face-api")> | null = null;
async function loadFaceApi() {
  if (!faceapiPromise) {
    faceapiPromise = (async () => {
      const mod = await import("@vladmandic/face-api");
      await Promise.all([
        mod.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        mod.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        mod.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);
      return mod;
    })();
  }
  return faceapiPromise;
}

export function FaceCapture({
  onDescriptor,
  onCancel,
  busy,
  autoStart = true,
  ctaLabel = "التقاط الوجه",
  autoCapture = false,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopAutoRef = useRef(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string>("");

  const start = async () => {
    setErr(null);
    stopAutoRef.current = false;
    try {
      setPhase("loading-models");
      await loadFaceApi();
      setPhase("starting-camera");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setPhase("ready");
      if (autoCapture) autoLoop();
    } catch (e: any) {
      console.error(e);
      setErr(e?.message || "تعذّر فتح الكاميرا");
      setPhase("error");
    }
  };

  const stop = () => {
    stopAutoRef.current = true;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const captureOnce = async (): Promise<number[] | null> => {
    if (!videoRef.current) return null;
    const faceapi = await loadFaceApi();
    const det = await faceapi
      .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor();
    if (!det) return null;
    return Array.from(det.descriptor);
  };

  const handleCapture = async () => {
    setPhase("scanning");
    setHint("جاري تحليل الوجه...");
    const desc = await captureOnce();
    if (!desc) {
      setHint("");
      setErr("لم يتم التعرف على الوجه. تأكد من الإضاءة الجيدة ومواجهة الكاميرا.");
      setPhase("ready");
      return;
    }
    setHint("تم التعرف ✓");
    await onDescriptor(desc);
    setPhase("ready");
  };

  const autoLoop = async () => {
    while (!stopAutoRef.current) {
      const desc = await captureOnce().catch(() => null);
      if (stopAutoRef.current) return;
      if (desc) {
        stopAutoRef.current = true;
        setHint("تم التعرف ✓");
        await onDescriptor(desc);
        return;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  };

  useEffect(() => {
    if (autoStart) start();
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-[4/3] w-full max-w-md overflow-hidden rounded-2xl border-2 border-primary/30 bg-black shadow-luxe">
        <video
          ref={videoRef}
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover"
        />
        {/* Frame overlay */}
        <div className="pointer-events-none absolute inset-6 rounded-full border-2 border-white/40" />
        {phase !== "ready" && phase !== "scanning" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-white">
            {phase === "error" ? (
              <>
                <XCircle className="h-10 w-10 text-destructive" />
                <p className="px-4 text-center text-sm">{err}</p>
                <button
                  onClick={start}
                  className="mt-2 rounded-md bg-white/15 px-4 py-2 text-sm hover:bg-white/25"
                >
                  إعادة المحاولة
                </button>
              </>
            ) : (
              <>
                <Loader2 className="h-8 w-8 animate-spin" />
                <p className="text-xs uppercase tracking-wider text-white/70">
                  {phase === "loading-models" ? "تحميل النموذج..." : "تشغيل الكاميرا..."}
                </p>
              </>
            )}
          </div>
        )}
        {hint && phase === "ready" && (
          <div className="absolute inset-x-0 bottom-2 text-center text-xs text-white drop-shadow">
            {hint}
          </div>
        )}
      </div>

      {err && phase === "ready" && (
        <p className="text-center text-sm text-destructive">{err}</p>
      )}

      <div className="flex gap-2">
        {!autoCapture && (
          <button
            onClick={handleCapture}
            disabled={phase !== "ready" || busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground shadow-elegant disabled:opacity-60"
          >
            {busy || phase === "scanning" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <ScanFace className="h-5 w-5" />
            )}
            {ctaLabel}
          </button>
        )}
        {onCancel && (
          <button
            onClick={() => {
              stop();
              onCancel();
            }}
            className="rounded-xl border bg-background px-4 py-3 text-sm hover:bg-accent"
          >
            إلغاء
          </button>
        )}
      </div>

      <p className="text-center text-[11px] text-muted-foreground">
        <Camera className="me-1 inline h-3 w-3" />
        لا تُحفظ صور — فقط بصمة رقمية مشفرة (128 رقم).
      </p>
    </div>
  );
}

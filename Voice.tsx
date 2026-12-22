import { useEffect, useState, useRef } from "react";
import { Mic, Square } from "lucide-react";
const reasons: Record<string, string> = {
  "not-allowed":
    "Microphone blocked. Allow microphone access for this site, then reload.",
  "service-not-allowed":
    "Browser dictation is disabled here. Try recording in Chrome or Edge.",
  network: "Browser dictation could not connect. Try recording instead.",
  "audio-capture": "No usable microphone. Check your Windows input device.",
  "no-speech": "No speech detected. Check the microphone level and try again.",
  "language-not-supported": "English dictation is unavailable in this browser.",
  NotReadableError: "Microphone busy. Close other recording apps, then retry.",
  NotFoundError: "No microphone detected. Connect an input device and retry.",
};
reasons.NotAllowedError = reasons["not-allowed"];
// Convert a short browser recording into mono 16 kHz WAV for transcription.
async function wav(blob: Blob) {
  const decoder = new AudioContext();
  try {
    const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(
      1,
      Math.min(160000, Math.ceil(audio.duration * 16000)),
      16000,
    );
    const source = offline.createBufferSource();
    source.buffer = audio;
    source.connect(offline.destination);
    source.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    const bytes = new ArrayBuffer(44 + samples.length * 2),
      v = new DataView(bytes);
    const label = (offset: number, text: string) =>
      new Uint8Array(bytes).set(new TextEncoder().encode(text), offset);
    label(0, "RIFF");
    v.setUint32(4, bytes.byteLength - 8, true);
    label(8, "WAVEfmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true);
    v.setUint32(28, 32000, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    label(36, "data");
    v.setUint32(40, bytes.byteLength - 44, true);
    let peak = 0;
    samples.forEach((x, i) => {
      peak = Math.max(peak, Math.abs(x));
      v.setInt16(44 + 2 * i, Math.max(-1, Math.min(x, 1)) * 32767, true);
    });
    if (peak < 0.002) throw Error(reasons["no-speech"]);
    return bytes;
  } finally {
    await decoder.close();
  }
}
type Props = {
  ai: boolean;
  signedIn: boolean;
  busy: boolean;
  login: () => void;
  ask: (q: string) => void;
  preview: (q: string) => void;
};
export default function Voice({
  ai,
  signedIn,
  busy,
  login,
  ask,
  preview,
}: Props) {
  const Speech =
    (window as any).SpeechRecognition ||
    (window as any).webkitSpeechRecognition;
  const record =
    ai && !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
  const [phase, set] = useState(""),
    [notice, say] = useState(""),
    [level, meter] = useState(0);
  const cancel = useRef(() => {}),
    finish = useRef(() => {});
  useEffect(() => () => cancel.current(), [signedIn]);
  function start(native: boolean) {
    if (!signedIn) return login();
    if (phase || busy) return;
    say("");
    set("Opening microphone…");
    let live = true;
    const stop = () => {
      live = false;
      set("");
      meter(0);
    };
    function fail(e: any) {
      if (!live) return;
      say(
        reasons[e.error || e.name] ||
          e.message ||
          "Recording failed. Try opening this page in Chrome or Edge.",
      );
      cancel.current();
      stop();
    }
    if (native) {
      try {
        const r = new Speech();
        cancel.current = () => {
          live = false;
          r.abort();
        };
        r.lang = "en-IN";
        r.interimResults = true;
        r.onstart = () => set("Listening…");
        r.onresult = (e: any) => {
          if (!live) return;
          const result = e.results[e.resultIndex || 0],
            text = result[0].transcript.trim();
          preview(text);
          if (result.isFinal !== false && text) {
            stop();
            ask(text);
          }
        };
        r.onend = () => {
          if (live) {
            say(reasons["no-speech"]);
            stop();
          }
        };
        r.onerror = fail;
        r.start();
      } catch (e) {
        fail(e);
      }
      return;
    }
    const controller = new AbortController();
    let stream: MediaStream | undefined,
      context: AudioContext | undefined,
      timer = 0,
      frame = 0;
    function release() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      if (context && context.state !== "closed") void context.close();
    }
    cancel.current = () => {
      live = false;
      controller.abort();
      release();
    };
    async function capture() {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live) {
        release();
        return;
      }
      context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(256);
      function measure() {
        analyser.getByteTimeDomainData(data);
        meter(
          Math.min(100, Math.max(...data.map((n) => Math.abs(n - 128))) * 3),
        );
        frame = requestAnimationFrame(measure);
      }
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onerror = fail;
      recorder.onstop = async () => {
        release();
        if (!live) return;
        set("Transcribing…");
        try {
          const body = await wav(new Blob(chunks, { type: recorder.mimeType }));
          const token = JSON.parse(localStorage.getItem("auth") || "{}").token;
          const res = await fetch("/api/matches/demo/transcribe", {
            method: "POST",
            headers: {
              "Content-Type": "audio/wav",
              Authorization: "Bearer " + token,
            },
            body,
            signal: controller.signal,
          });
          const out = await res.json();
          if (!res.ok) throw Error(out.error);
          if (live) {
            stop();
            ask(out.transcript);
          }
        } catch (e) {
          fail(e);
        }
      };
      recorder.start();
      measure();
      set("Recording");
      finish.current = () => {
        if (recorder.state === "recording") recorder.stop();
      };
      timer = window.setTimeout(finish.current, 10000);
    }
    capture().catch(fail);
  }
  if (!record && !Speech)
    return <p>Open this page in Chrome or Edge to use voice input.</p>;
  return (
    <div className="voice">
      <div className="flex flex-wrap gap-2">
        <button
          className="chip"
          disabled={busy || (!!phase && phase !== "Recording")}
          onClick={() =>
            phase === "Recording" ? finish.current() : start(!record)
          }
        >
          {phase === "Recording" ? <Square /> : <Mic />}
          {phase === "Recording" ? "Stop & ask" : phase || "Use microphone"}
        </button>
        {phase ? (
          <button
            className="chip"
            onClick={() => {
              cancel.current();
              set("");
              meter(0);
            }}
          >
            Cancel
          </button>
        ) : (
          record &&
          Speech && (
            <button
              className="chip"
              disabled={busy}
              onClick={() => start(true)}
            >
              Browser dictation
            </button>
          )
        )}
      </div>
      {phase === "Recording" && (
        <div className="meter">
          <i style={{ width: level + "%" }} />
        </div>
      )}
      <p role="status">
        {notice ||
          (record
            ? "Use microphone sends up to 10 seconds of audio to Gemini for transcription. Tap Stop & ask when finished."
            : "Speak after Listening appears.")}
      </p>
    </div>
  );
}

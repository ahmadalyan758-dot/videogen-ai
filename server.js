require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { execFile } = require("child_process");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

const OUTPUT_DIR = path.join(__dirname, "outputs");
const TMP_DIR = path.join(__dirname, "tmp");
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

// Accept one uploaded image or video up to 50 MB, kept in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// In-memory job store (resets when the server restarts)
const jobs = new Map();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/videos", express.static(OUTPUT_DIR));

// Run ffmpeg with an argument list (no shell, so no injection risk)
function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", ["-y", ...args], { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error("ffmpeg error: " + String(stderr).slice(-300)));
      else resolve();
    });
  });
}

// Turn the page's settings into numbers
function parseSettings(body) {
  // "30 seconds" -> 30, keep between 3 and 60
  const seconds = Math.min(Math.max(parseInt(body.duration, 10) || 30, 3), 60);

  // "1080p Full HD" -> 1080
  const short = parseInt(body.resolution, 10) || 1080;
  const ratio = String(body.ratio || "16:9");

  let w, h;
  if (ratio.includes("9:16")) {
    w = short;
    h = Math.round((short * 16) / 9);
  } else if (ratio.includes("1:1")) {
    w = short;
    h = short;
  } else if (ratio.includes("4:3")) {
    h = short;
    w = Math.round((short * 4) / 3);
  } else {
    h = short;
    w = Math.round((short * 16) / 9);
  }

  // H.264 needs even dimensions
  w -= w % 2;
  h -= h % 2;

  return { w, h, seconds };
}

// Build the MP4 file for one job
async function buildVideo(job, file, settings) {
  const { w, h, seconds } = settings;
  const fps = 25;
  const out = path.join(OUTPUT_DIR, `${job.id}.mp4`);

  // Shared video output options; -an removes audio
  const common = ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an"];

  if (!file) {
    // No upload: a plain background of the chosen length and size
    await runFfmpeg([
      "-f", "lavfi",
      "-i", `color=c=0x1a1033:s=${w}x${h}:r=${fps}:d=${seconds}`,
      ...common,
      out,
    ]);
    return;
  }

  const inPath = path.join(TMP_DIR, `${job.id}-input`);
  fs.writeFileSync(inPath, file.buffer);

  try {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      // Still image: slow zoom (Ken Burns effect)
      const frames = seconds * fps;
      const big = `${w * 2}x${h * 2}`;
      const vf =
        `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},` +
        `zoompan=z='min(zoom+0.0008,1.25)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${w}x${h}:fps=${fps}`;
      await runFfmpeg(["-i", inPath, "-vf", vf, ...common, out]);
    } else {
      // Uploaded video: trim to the chosen length and fit the frame
      const vf =
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,` +
        `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=${fps}`;
      await runFfmpeg(["-i", inPath, "-t", String(seconds), "-vf", vf, ...common, out]);
    }
  } finally {
    fs.unlinkSync(inPath);
  }
}

// Run in the background so the page isn't kept waiting
async function processJob(job, file, settings) {
  try {
    job.status = "processing";
    job.message = "Building your video with ffmpeg...";
    await buildVideo(job, file, settings);
    job.status = "completed";
    job.message = "Your video is ready.";
    job.video_url = `/videos/${job.id}.mp4`;
  } catch (err) {
    console.error(err);
    job.status = "failed";
    job.message = "Could not build the video. " + err.message;
  }
}

// Create a job. The page sends FormData with a field named "media".
app.post("/api/jobs", upload.any(), (req, res) => {
  try {
    const file = (req.files || []).find((f) => f.fieldname === "media") || null;
    const settings = parseSettings(req.body || {});
    console.log("Settings:", settings, "File:", file ? file.mimetype : "none");

    const id = crypto.randomUUID();
    const job = { id, status: "queued", message: "Job queued", video_url: null };
    jobs.set(id, job);

    res.json({ status: "queued", id });

    processJob(job, file, settings);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not create the job." });
  }
});

// Check a job's status. The page polls this every few seconds.
app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    return res.status(404).json({ error: "Job not found." });
  }
  res.json(job);
});

// Unknown API routes return JSON, not HTML
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Unknown API route." });
});

app.listen(PORT, () => {
  console.log(`VIDEOGEN AI running at http://localhost:${PORT}`);
});

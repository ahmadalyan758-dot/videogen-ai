require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

// Accept uploaded images or videos up to 50 MB, kept in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// In-memory job store (resets when the server restarts)
const jobs = new Map();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Create a job. The page sends FormData, so multer parses it.
app.post("/api/jobs", upload.any(), async (req, res) => {
  try {
    const fields = Object.keys(req.body || {});
    console.log("Received fields:", fields);

    // Demo mode: no API key yet
    if (!process.env.VIDEO_API_KEY) {
      return res.json({
        status: "demo",
        id: null,
        message: "Demo mode: add VIDEO_API_KEY to .env to generate real videos.",
      });
    }

    // Real mode: create the job and start it with the provider
    const id = crypto.randomUUID();
    jobs.set(id, { id, status: "queued", message: "Job queued", video_url: null });

    // The provider call goes here later.
    jobs.get(id).status = "failed";
    jobs.get(id).message = "No video provider is configured yet.";

    return res.json({ status: "queued", id });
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

// Catch any unknown /api route so the browser gets JSON, not HTML
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Unknown API route." });
});

app.listen(PORT, () => {
  console.log(`VIDEOGEN AI running at http://localhost:${PORT}`);
});

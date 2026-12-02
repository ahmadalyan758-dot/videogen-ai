require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Video generation endpoint
app.post("/api/generate", async (req, res) => {
  const { prompt } = req.body;

  if (!prompt || prompt.trim().length < 3) {
    return res.status(400).json({ error: "Please enter a longer prompt." });
  }

  try {
    const result = await generateVideo(prompt.trim());
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Video generation failed. Please try again." });
  }
});

// Demo mode until you add a real video provider
async function generateVideo(prompt) {
  if (!process.env.VIDEO_API_KEY) {
    await new Promise((r) => setTimeout(r, 2000));
    return {
      status: "demo",
      message: "Demo mode: add VIDEO_API_KEY to .env to generate real videos.",
      videoUrl: "https://www.w3schools.com/html/mov_bbb.mp4",
      prompt,
    };
  }

  // The real provider call goes here later.
  throw new Error("Provider not configured yet");
}

app.listen(PORT, () => {
  console.log(`VIDEOGEN AI running at http://localhost:${PORT}`);
});

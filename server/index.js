    import express from "express";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const app = express();
const PORT = 3001;
const DATA_FILE = join(process.cwd(), "experiments.json");

app.use(express.json());

async function readExperiments() {
  try {
    return JSON.parse(await readFile(DATA_FILE, "utf8"));
  } catch {
    return [];
  }
}

app.get("/api/experiments", async (_req, res) => {
  res.json(await readExperiments());
});

app.post("/api/experiments", async (req, res) => {
  const { name, readings } = req.body;

  if (!name || !Array.isArray(readings)) {
    return res.status(400).json({ error: "Invalid experiment data" });
  }

  const experiments = await readExperiments();

  const experiment = {
    id: Date.now().toString(),
    name,
    createdAt: new Date().toISOString(),
    readings
  };

  experiments.unshift(experiment);

  await writeFile(DATA_FILE, JSON.stringify(experiments, null, 2));

  res.status(201).json(experiment);
});

app.listen(PORT, () => {
  console.log(`Wind Tunnel API running on http://localhost:${PORT}`);
});
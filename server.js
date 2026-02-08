import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, promises as fs } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { homedir } from 'os';

// Load .env manually (no dotenv dependency)
const __dirname = dirname(fileURLToPath(import.meta.url));
try {
  const envFile = readFileSync(join(__dirname, '.env'), 'utf-8');
  for (const line of envFile.split('\n')) {
    const [key, ...vals] = line.split('=');
    if (key && vals.length) process.env[key.trim()] = vals.join('=').trim();
  }
} catch {}

const app = express();
app.use(express.static(join(__dirname, 'public')));
app.use(express.json({ limit: '50mb' }));

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── Helper: Extract user messages from ChatGPT export JSON ──────────
function extractUserMessages(jsonData) {
  const conversations = Array.isArray(jsonData) ? jsonData : [jsonData];
  const messages = [];

  for (const conv of conversations) {
    if (conv.mapping) {
      for (const node of Object.values(conv.mapping)) {
        const msg = node.message;
        if (msg?.author?.role === 'user' && msg?.content?.parts) {
          for (const part of msg.content.parts) {
            if (typeof part === 'string' && part.trim()) {
              messages.push(part.trim());
            }
          }
        }
      }
    }
  }
  return messages;
}

// ── Load local ChatGPT export (avoids 107MB browser upload) ─────────
app.post('/api/upload-local', async (req, res) => {
  try {
    // Try multiple possible paths (handles sandbox + real Mac)
    const possiblePaths = [
      '/sessions/dazzling-cool-cannon/mnt/juliusritter/Downloads/Julius_Ritter_Chat_GPT_Export/conversations.json',
      join(homedir(), 'Downloads', 'Julius_Ritter_Chat_GPT_Export', 'conversations.json'),
      '/Users/juliusritter/Downloads/Julius_Ritter_Chat_GPT_Export/conversations.json',
    ];
    let defaultPath = possiblePaths[0];
    for (const p of possiblePaths) {
      try { await fs.access(p); defaultPath = p; break; } catch {}
    }
    const filePath = req.body.path || defaultPath;

    console.log(`Reading: ${filePath}`);
    const raw = await fs.readFile(filePath, 'utf-8');
    console.log(`Loaded ${(raw.length / 1024 / 1024).toFixed(1)}MB`);

    const data = JSON.parse(raw);
    const messages = extractUserMessages(data);
    const text = messages.join('\n\n').slice(0, 60000);

    console.log(`Extracted ${messages.length} messages → ${text.length} chars`);
    res.json({ text, messageCount: messages.length });
  } catch (err) {
    console.error('Upload-local error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Analyze chat for limiting beliefs (Claude) ──────────────────────
app.post('/api/analyze', async (req, res) => {
  try {
    const { chatText } = req.body;
    const truncated = chatText.slice(0, 60000);

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 1024,
      messages: [{
        role: 'user',
        content: `You are a psychologist analyzing someone's chat conversations to identify their most prominent limiting belief.

A limiting belief is a recurring false or unhelpful belief that constrains a person — something they believe about themselves that holds them back.

Analyze the following chat messages (written by the user) and identify the SINGLE most prominent limiting belief.

Return ONLY valid JSON in this exact format:
{
  "belief": "the limiting belief stated in first person, e.g. I'm not technical enough",
  "category": "one of: cliff, room, office, stage, forest",
  "evidence": "1-2 sentence explanation of what patterns you saw, written casually like you're talking to a friend",
  "scene_intro": "A warm, casual 1-2 sentence intro. NOT dramatic or theatrical. Write like a friend gently explaining what's going on. Example: 'Looks like there's someone up ahead who wants to talk. They seem to know something about what's been on your mind.'",
  "npc_name": "A simple first name (e.g. 'Sam', 'Maya', 'Eli') — NOT a title like 'The Guardian' or 'Oracle'",
  "npc_description": "Who the NPC is, written casually. e.g. 'A traveler who's been through something similar' — NOT theatrical",
  "challenge": "What the player will explore in conversation, 1 casual sentence",
  "system_prompt": "You are [npc_name], a warm and down-to-earth person the player meets in the desert. You've been through something similar to what they're going through. Talk like a real person — casual, warm, sometimes funny. Use contractions. Ask real questions. Share small personal anecdotes. NO dramatic monologues, NO 'thee/thou', NO theatrical language, NO poetic descriptions of the environment. Just be a genuine human having a real conversation about what's holding them back. Your goal is to help them see their limiting belief clearly and start to let go of it. Keep responses to 2-3 sentences max. When the player shows genuine growth, self-awareness, or a real shift in perspective, end your response with [VICTORY]."
}

Category guide:
- "cliff": fear of failure, risk-aversion, not being brave, fear of the unknown, playing it safe
- "room": lack of empathy, emotional distance, difficulty connecting, not caring enough
- "office": not technical, imposter syndrome, not smart enough, fear of learning
- "stage": fear of judgment, not confident, social anxiety, fear of speaking up
- "forest": any other limiting belief (mystical forest challenge)

USER'S CHAT MESSAGES:
${truncated}`
      }]
    });

    const text = response.content[0].text;
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON in response');
    res.json(JSON.parse(jsonMatch[0]));
  } catch (err) {
    console.error('Analysis error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── NPC Dialogue (Infinity / DeepSeek with Claude fallback) ─────────
app.post('/api/dialogue', async (req, res) => {
  try {
    const { messages, systemPrompt } = req.body;
    const apiKey = process.env.INFINITY_API_KEY;
    let reply;

    if (apiKey && apiKey !== 'your-infinity-api-key-here') {
      try {
        const resp = await fetch('https://api.infinity.inc/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'QuantTrio/DeepSeek-V3.2-AWQ',
            messages: [{ role: 'system', content: systemPrompt }, ...messages],
            max_tokens: 300,
          }),
        });
        if (!resp.ok) throw new Error(`Infinity: ${resp.status}`);
        const data = await resp.json();
        reply = data.choices[0].message.content;
      } catch (infinityErr) {
        console.warn('Infinity fallback to Claude:', infinityErr.message);
        // Fall through to Claude
      }
    }

    if (!reply) {
      const response = await anthropic.messages.create({
        model: 'claude-sonnet-4-5-20250929',
        max_tokens: 300,
        system: systemPrompt,
        messages,
      });
      reply = response.content[0].text;
    }

    res.json({ reply });
  } catch (err) {
    console.error('Dialogue error:', err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n  ⚡ Belief Breaker running at http://localhost:${PORT}\n`);
});

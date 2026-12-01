// providers/minimax.js
// MiniMax Provider 实现，封装现有 minimaxChat 逻辑

import { loadEnv } from '../lib/env.js';
const API_URL = 'https://api.minimaxi.com/anthropic/v1/messages';
const MODEL = 'MiniMax-M2.7';

export class MinimaxProvider {
  async complete(prompt, systemPrompt = '') {
    const env = loadEnv();
    const API_KEY = env.MINIMAX_API_KEY;

    if (!API_KEY) {
      throw new Error('MINIMAX_API_KEY is not set (checked process.env, $TIDE_ENV_FILE, /etc/tide/tide.env, ./.env)');
    }

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${API_KEY}`,
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 2000,
          system: systemPrompt || 'You are a tech writer. Keep responses clear and direct.',
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        throw new Error(`API request failed with status ${response.status}`);
      }

      const data = JSON.parse(await response.text());

      let textOutput = '';
      for (const block of data.content || []) {
        if (block.type === 'text') textOutput += block.text;
      }

      if (!textOutput) {
        for (const block of data.content || []) {
          if (block.type === 'thinking') {
            const m = block.thinking.match(/(?:Thus output:|So answer:|Output:)\s*"([^"]+)"/);
            if (m) return m[1];
            const cn = block.thinking.match(/[\u4e00-\u9fff]{2,30}/g);
            if (cn) return cn[cn.length - 1];
          }
        }
      }

      return textOutput.trim().slice(0, 1000);
    } catch (err) {
      console.error('   [MiniMax error]:', err);
      return null;
    }
  }
}
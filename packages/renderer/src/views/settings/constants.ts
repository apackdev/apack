export const DISCORD_URL = 'https://discord.gg/JvbHRXcYp6';
export const MEMORIAL_URL =
  'https://www.postandcourier.com/northaugusta/archive/news/profile-kathie-ulrich/article_d1f14448-0fc8-54df-a1b0-3c404c99cfcc.html';

export const API_KEY_URLS = {
  anthropic: 'https://console.anthropic.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  google: 'https://aistudio.google.com/apikey',
  groq: 'https://console.groq.com/keys',
  mistral: 'https://console.mistral.ai/api-keys',
  cohere: 'https://dashboard.cohere.com/api-keys',
} as const;

/** Providers the assistant needs a key for, at least one of them, before chatting and its birth flow */
export const REQUIRED_PROVIDERS = ['openai', 'anthropic'] as const;

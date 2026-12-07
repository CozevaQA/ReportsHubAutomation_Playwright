import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

async function main() {

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is missing from .env'
    );
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-3.6-flash',
    input:
      'You are an AI test automation assistant. Reply with exactly: Gemini connection successful.',
    generation_config: {
      thinking_level: 'low',
    },
  });

  console.log('\nGemini response:\n');
  console.log(interaction.output_text);
}

main().catch((error) => {
  console.error('\nGemini test failed:\n');
  console.error(error);
  process.exit(1);
});


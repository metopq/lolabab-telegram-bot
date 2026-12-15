export class VideoDanceService {
  private falKey: string | null;
  private modelPath: string;

  constructor(falKey = process.env.FAL_KEY, modelPath = 'fal-ai/ltx-video/image-to-video') {
    const trimmed = falKey?.trim();
    this.falKey = trimmed && trimmed !== 'your_fal_api_key_here' ? trimmed : null;
    this.modelPath = modelPath;
  }

  get isEnabled(): boolean {
    return this.falKey !== null;
  }

  async generateElenaDanceVideo(imageUrl: string, style = 'salsa'): Promise<string> {
    if (!this.falKey) {
      throw new Error('FAL_KEY is not configured.');
    }

    const stylePrompts: Record<string, string> = {
      salsa: 'The woman in the portrait dances gracefully with smooth salsa hip and shoulder rhythm, smiling warmly, cinematic evening lighting, vertical Reels motion.',
      groove: 'The woman in the portrait sways smoothly to a slow midnight R&B beat, confident warm smile, subtle hair movement, cinematic lighting.',
      hiphop: 'The woman in the portrait dances energetically to an upbeat club rhythm, playful confident smile, smooth 30fps motion.',
    };

    const submitRes = await fetch(`https://queue.fal.run/${this.modelPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${this.falKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: imageUrl,
        prompt: stylePrompts[style] || stylePrompts.salsa,
      }),
    });

    if (!submitRes.ok) {
      const errText = await submitRes.text().catch(() => '');
      throw new Error(`fal.ai rejected request (${submitRes.status}): ${errText || submitRes.statusText}`);
    }

    const queued = (await submitRes.json()) as {
      request_id: string;
      status_url: string;
      response_url: string;
    };

    const deadline = Date.now() + 75_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      const statusRes = await fetch(queued.status_url, {
        headers: { Authorization: `Key ${this.falKey}` },
      });
      if (!statusRes.ok) continue;
      const statusData = (await statusRes.json()) as { status?: string };
      if (statusData.status === 'COMPLETED') {
        const resultRes = await fetch(queued.response_url, {
          headers: { Authorization: `Key ${this.falKey}` },
        });
        const resultData = (await resultRes.json()) as { video?: { url?: string } };
        if (resultData.video?.url) {
          return resultData.video.url;
        }
        throw new Error('fal.ai completed without returning a video URL.');
      }
      if (statusData.status === 'FAILED') {
        throw new Error('fal.ai video generation failed.');
      }
    }

    throw new Error('Video generation timed out.');
  }
}

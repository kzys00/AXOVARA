import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  InteractionStatus,
  Modality,
  Type,
} from '@google/genai';
import type {
  FunctionDeclaration,
  LiveServerMessage,
} from '@google/genai';
import { createApiApp } from './server/createApp.ts';
import {
  liveAi,
  hasGeminiKey,
  getTargetLanguageInstruction,
} from './server/gemini.ts';
import type { SupportedLanguageCode } from './src/types/search.ts';

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV === 'production') {
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    if (
      pathname === '/ws/live-voice' ||
      pathname === '/ws/live-translate' ||
      pathname === '/ws/live-transcribe'
    ) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const targetLang = (reqUrl.searchParams.get('lang') || 'en') as SupportedLanguageCode;

    if (!hasGeminiKey()) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'Gemini API key is not configured on the server.' }));
      clientWs.close();
      return;
    }

    // A. Live Voice Conversation Search (gemini-4-live)
    if (pathname === '/ws/live-voice') {
      let session: any = null;
      let clientClosed = false;
      const pendingInputs: Array<{ audio?: string; text?: string }> = [];

      const dispatchLiveVoiceInput = (activeSession: any, msg: { audio?: string; text?: string }) => {
        if (!activeSession) return;
        if (msg.audio) {
          activeSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          activeSession.sendRealtimeInput({ text: String(msg.text) });
        }
      };

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg || (!msg.audio && !msg.text)) return;
          if (session) {
            dispatchLiveVoiceInput(session, msg);
          } else if (pendingInputs.length < 64) {
            pendingInputs.push(msg);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingInputs.length = 0;
        try {
          session?.close();
        } catch {}
      });

      const executeAxovaraSearchTool: FunctionDeclaration = {
        name: 'execute_axovara_search',
        description: 'Triggers a real-time multi-dimensional web search on the Axovara main interface for the user.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: {
              type: Type.STRING,
              description: 'Clean search query extracted from the user voice conversation.',
            },
          },
          required: ['query'],
        },
      };

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
            },
            tools: [{ functionDeclarations: [executeAxovaraSearchTool] }],
            systemInstruction: `あなたは知識探索エンジン「Axovara」の音声対話パートナーです。
ユーザーの質問に自然な音声で分かりやすく簡潔に答えつつ、調べたいテーマや検索意図があれば必ず execute_axovara_search ツールを呼び出して画面に検索結果を表示してください。応答言語は ${getTargetLanguageInstruction(targetLang)} を基本とします。`,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              }
              if (content?.interactionStatus) {
                clientWs.send(
                  JSON.stringify({
                    type: 'status',
                    busy: content.interactionStatus === InteractionStatus.IN_PROGRESS,
                  })
                );
              }
              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.name === 'execute_axovara_search') {
                  const q = String((call.args as any)?.query || '').trim();
                  if (q) {
                    clientWs.send(JSON.stringify({ type: 'search_command', query: q }));
                  }
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: { status: 'triggered', query: q },
                      },
                    ],
                  });
                }
              }
            },
            onerror: (err: any) => {
              console.error('[LiveVoice] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Live voice session error' }));
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `音声セッションが切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingInputs.length > 0) {
          const item = pendingInputs.shift()!;
          dispatchLiveVoiceInput(session, item);
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'voice' }));
      } catch (err: any) {
        console.error('[LiveVoice] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Voice' }));
          clientWs.close();
        }
      }
      return;
    }

    // B. Live Speech-to-Speech Translation (gemini-4-live-translate)
    if (pathname === '/ws/live-translate') {
      let session: any = null;
      let clientClosed = false;
      const pendingAudio: string[] = [];

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg?.audio) return;
          if (session) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudio.length < 64) {
            pendingAudio.push(msg.audio);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingAudio.length = 0;
        try {
          session?.close();
        } catch {}
      });

      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live-translate',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode: targetLang,
              echoTargetLanguage: false,
            },
          } as any,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }));
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              }
            },
            onerror: (err: any) => {
              console.error('[LiveTranslate] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Live translation error' }));
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `リアルタイム翻訳が切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingAudio.length > 0) {
          const audio = pendingAudio.shift()!;
          session.sendRealtimeInput({
            audio: { data: audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'translate', targetLang }));
      } catch (err: any) {
        console.error('[LiveTranslate] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Translate' }));
          clientWs.close();
        }
      }
      return;
    }

    // C. Live Audio Transcription (gemini-3.5-transcribe-live)
    if (pathname === '/ws/live-transcribe') {
      let session: any = null;
      let clientClosed = false;
      const pendingAudio: string[] = [];

      clientWs.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg?.audio) return;
          if (session) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudio.length < 64) {
            pendingAudio.push(msg.audio);
          }
        } catch {}
      });

      clientWs.on('close', () => {
        clientClosed = true;
        pendingAudio.length = 0;
        try {
          session?.close();
        } catch {}
      });

      try {
        session = await liveAi.live.connect({
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {
              languageCodes: [],
            },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'interim_transcript',
                    text: content.interimInputTranscription.text,
                  })
                );
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'transcript',
                    text: content.inputTranscription.text,
                  })
                );
              }
            },
            onerror: (err: any) => {
              console.error('[LiveTranscribe] Gemini error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({ type: 'error', message: err?.message || 'Live transcription error' })
                );
              }
            },
            onclose: (ev: any) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const code = ev?.code;
                if (code && code !== 1000 && code !== 1001) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'error',
                      message: ev?.reason || `音声文字起こしセッションが切断されました (code: ${code})`,
                    })
                  );
                } else {
                  clientWs.send(JSON.stringify({ type: 'closed', code }));
                }
                clientWs.close();
              }
            },
          },
        });

        if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
          try {
            session?.close();
          } catch {}
          return;
        }

        while (pendingAudio.length > 0) {
          const audio = pendingAudio.shift()!;
          session.sendRealtimeInput({
            audio: { data: audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        clientWs.send(JSON.stringify({ type: 'ready', mode: 'transcribe' }));
      } catch (err: any) {
        console.error('[LiveTranscribe] Connect failed:', err?.message);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({ type: 'error', message: err?.message || 'Failed to start Live Transcribe' })
          );
          clientWs.close();
        }
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Axovara] Server started on http://0.0.0.0:${PORT}`);
  });
}

startServer();

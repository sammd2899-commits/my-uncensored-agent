import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatUrl,
  buildModelsUrl,
  buildRequestHeaders,
  classifyEndpointError,
  extractModelsFromResponse,
  normalizeEndpointUrl,
  slugifyProviderId,
} from './endpointUtils';
import {
  cleanOptimizedPrompt,
  computePromptSavings,
  generateChatTitle,
  parseSseLine,
  parseThinkTags,
} from './streamParser';
import {
  createDefaultEndpoints,
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APPEARANCE,
  parseBackupJson,
  serializeBackup,
} from './storage';

test('slugifyProviderId converts display names into clean Hermes provider slugs', () => {
  assert.equal(slugifyProviderId('Kaggle Qwen4 35B'), 'kaggle-qwen4-35b');
  assert.equal(slugifyProviderId('  My Local LM-Studio!! '), 'my-local-lm-studio');
  assert.equal(slugifyProviderId(''), '');
});

test('normalizeEndpointUrl trims trailing slashes and builds models/chat URLs', () => {
  assert.equal(
    normalizeEndpointUrl('  https://abc123.ngrok-free.app/v1///  '),
    'https://abc123.ngrok-free.app/v1'
  );
  assert.equal(
    buildModelsUrl('https://abc123.ngrok-free.app/v1/'),
    'https://abc123.ngrok-free.app/v1/models'
  );
  assert.equal(
    buildChatUrl('https://abc123.ngrok-free.app/v1/', 'chat-completions'),
    'https://abc123.ngrok-free.app/v1/chat/completions'
  );
  assert.equal(
    buildChatUrl('https://abc123.ngrok-free.app/v1', 'responses'),
    'https://abc123.ngrok-free.app/v1/responses'
  );
  assert.equal(
    buildChatUrl('https://abc123.ngrok-free.app/v1', 'anthropic-messages'),
    'https://abc123.ngrok-free.app/v1/messages'
  );
});

test('buildRequestHeaders enforces mandatory Ngrok skip header and Bearer fallback', () => {
  const defaultHeaders = buildRequestHeaders('');
  assert.equal(defaultHeaders['ngrok-skip-browser-warning'], 'true');
  assert.equal(defaultHeaders['Content-Type'], 'application/json');
  assert.equal(defaultHeaders.Authorization, 'Bearer lm-studio');

  const customHeaders = buildRequestHeaders('sk-secret-123', 'anthropic-messages');
  assert.equal(customHeaders['ngrok-skip-browser-warning'], 'true');
  assert.equal(customHeaders.Authorization, 'Bearer sk-secret-123');
  assert.equal(customHeaders['x-api-key'], 'sk-secret-123');
});

test('extractModelsFromResponse reads OpenAI data arrays and deduplicates IDs', () => {
  const models = extractModelsFromResponse({
    object: 'list',
    data: [
      { id: 'qwen4-35b-heretic-v3' },
      { id: 'qwen2.5-coder-14b' },
      { id: 'qwen4-35b-heretic-v3' },
    ],
  });
  assert.deepEqual(models, ['qwen4-35b-heretic-v3', 'qwen2.5-coder-14b']);
});

test('classifyEndpointError identifies Ngrok ERR_NGROK_3200 and HTML interstitials', () => {
  const offline = classifyEndpointError(404, 'The endpoint foo.ngrok-free.app is offline. ERR_NGROK_3200');
  assert.equal(offline.code, 'ERR_NGROK_3200');
  assert.equal(offline.isNgrokOffline, true);

  const html = classifyEndpointError(200, '<!DOCTYPE html><html><body>ngrok-free visit site</body></html>');
  assert.equal(html.isNgrokOffline, true);

  const cors = classifyEndpointError(undefined, undefined, new TypeError('Failed to fetch'));
  assert.equal(cors.code, 'NETWORK_OR_CORS');
  assert.equal(cors.isNgrokOffline, true);
});

test('parseThinkTags handles streaming incomplete and complete <think> blocks', () => {
  const streaming = parseThinkTags('<think>Analyzing the problem step by step...');
  assert.equal(streaming.isThinking, true);
  assert.equal(streaming.reasoning, 'Analyzing the problem step by step...');
  assert.equal(streaming.content, '');

  const complete = parseThinkTags('<think>Check edge cases.</think>\n\nHere is the solution.');
  assert.equal(complete.isThinking, false);
  assert.equal(complete.reasoning, 'Check edge cases.');
  assert.equal(complete.content, 'Here is the solution.');
});

test('parseSseLine extracts deltas across Chat Completions, reasoning_content, Responses, and Anthropic', () => {
  const chatChunk = parseSseLine(
    'data: {"choices":[{"delta":{"content":"Hello","reasoning_content":"Step 1"}}]}',
    'chat-completions'
  );
  assert.equal(chatChunk.contentDelta, 'Hello');
  assert.equal(chatChunk.reasoningDelta, 'Step 1');

  const doneChunk = parseSseLine('data: [DONE]', 'chat-completions');
  assert.equal(doneChunk.done, true);

  const responsesChunk = parseSseLine(
    'data: {"type":"response.output_text.delta","delta":"World"}',
    'responses'
  );
  assert.equal(responsesChunk.contentDelta, 'World');

  const anthropicChunk = parseSseLine(
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}',
    'anthropic-messages'
  );
  assert.equal(anthropicChunk.contentDelta, 'Hi');
});

test('computePromptSavings and generateChatTitle compute accurate efficiency metrics', () => {
  const savings = computePromptSavings(
    'Hey can you please maybe help me write a python script that sorts a list of dictionaries by date? Thanks so much!',
    'Write a Python script to sort a list of dicts by date.'
  );
  assert.ok(savings.savedChars > 40);
  assert.ok(savings.savedPercent > 40);
  assert.ok(savings.estTokensSaved >= 10);

  assert.equal(generateChatTitle('   # Build a FastAPI webhook handler  '), 'Build a FastAPI webhook handler');
});

test('backup serialization and validation round-trips cleanly and rejects corrupt JSON', () => {
  const raw = serializeBackup({
    endpoints: createDefaultEndpoints(),
    chats: [],
    agentSettings: DEFAULT_AGENT_SETTINGS,
    appearance: DEFAULT_APPEARANCE,
  });

  const parsed = parseBackupJson(raw);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.endpoints.length, 1);
    assert.equal(parsed.data.endpoints[0].providerId, 'kaggle-qwen4-heretic-v3');
    assert.equal(parsed.data.endpoints[0].defaultModel, 'qwen4-35b-heretic-v3');
  }

  const invalid = parseBackupJson('{not valid json');
  assert.equal(invalid.ok, false);
});

test('cleanOptimizedPrompt strips think blocks, code fences, and outer quotes, returning empty on blank output', () => {
  assert.equal(
    cleanOptimizedPrompt('<think>Shortening request</think>\n"Explain React useEffect cleanup concisely."'),
    'Explain React useEffect cleanup concisely.'
  );
  assert.equal(
    cleanOptimizedPrompt("```markdown\n'List 3 PostgreSQL indexing tips.'\n```"),
    'List 3 PostgreSQL indexing tips.'
  );
  assert.equal(cleanOptimizedPrompt('<think>only thoughts, no output</think>   '), '');
  assert.equal(cleanOptimizedPrompt('   \n  '), '');
});

test('parseSseLine captures embedded SSE error payloads and tool_calls deltas', () => {
  const errChunk = parseSseLine(
    'data: {"error":{"message":"context length exceeded"}}',
    'chat-completions'
  );
  assert.equal(errChunk.error, 'context length exceeded');

  const toolChunk = parseSseLine(
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"calculator","arguments":"{\\"expression\\":\\"6*7\\"}"}}]}}]}',
    'chat-completions'
  );
  assert.equal(toolChunk.toolCallDeltas?.length, 1);
  assert.equal(toolChunk.toolCallDeltas?.[0].name, 'calculator');
});

test('parseAutonomousPlan extracts 2-4 clean numbered steps', async () => {
  const { parseAutonomousPlan } = await import('./streamParser');
  const steps = parseAutonomousPlan(
    '<think>planning</think>\n1. **Inspect schema** and constraints\n2. Build API client\n3. Verify edge cases\n4. Summarize findings\n5. Extra ignored'
  );
  assert.equal(steps.length, 4);
  assert.equal(steps[0], 'Inspect schema** and constraints'.replace('** ', ' '));
  assert.equal(steps[1], 'Build API client');
});

test('evaluateSafeExpression computes math accurately and rejects code injection', async () => {
  const { evaluateSafeExpression } = await import('./safeMath');
  assert.equal(evaluateSafeExpression('(12 + 8) * 3 / 2'), 30);
  assert.equal(evaluateSafeExpression('sqrt(144) + pow(2, 5)'), 44);
  assert.equal(evaluateSafeExpression('Math.max(4, 19, 2)'), 19);
  assert.throws(() => evaluateSafeExpression('process.exit(1)'));
  assert.throws(() => evaluateSafeExpression('10 / 0'));
});

test('cryptoUtils hashes/verifies PINs and round-trips AES-GCM encrypted backups', async () => {
  const {
    decryptBackupJson,
    encryptBackupJson,
    generateSalt,
    hashPin,
    isEncryptedBackup,
    verifyPin,
  } = await import('./cryptoUtils');

  const salt = generateSalt();
  const hash = await hashPin('4829', salt);
  assert.equal(await verifyPin('4829', salt, hash), true);
  assert.equal(await verifyPin('1111', salt, hash), false);

  const plain = JSON.stringify({ hello: 'lumina', endpoints: [] });
  const encrypted = await encryptBackupJson(plain, 'my-strong-passphrase');
  assert.equal(isEncryptedBackup(encrypted), true);
  assert.equal(isEncryptedBackup(plain), false);

  const decrypted = await decryptBackupJson(encrypted, 'my-strong-passphrase');
  assert.equal(decrypted, plain);
  await assert.rejects(() => decryptBackupJson(encrypted, 'wrong-passphrase'));
});

test('tokenUtils estimates tokens, parses 32768 context window, caps max_tokens, and trims history safely', async () => {
  const {
    capOutputMaxTokens,
    estimateChatTokens,
    formatTokenCount,
    parseContextWindow,
    trimMessagesToContextBudget,
  } = await import('./tokenUtils');
  const { DEFAULT_AGENT_SETTINGS } = await import('./storage');

  assert.equal(DEFAULT_AGENT_SETTINGS.enableThinking, false);
  assert.equal(DEFAULT_AGENT_SETTINGS.thinkingMode, 'off');
  assert.equal(DEFAULT_AGENT_SETTINGS.temperature, 1.0);
  assert.equal(DEFAULT_AGENT_SETTINGS.topP, 0.95);
  assert.equal(DEFAULT_AGENT_SETTINGS.maxTokens, 3072);
  assert.equal(DEFAULT_AGENT_SETTINGS.repeatPenalty, 1.0);
  assert.equal(parseContextWindow('65536'), 65536);
  assert.equal(parseContextWindow('32768'), 32768);
  assert.equal(parseContextWindow('Auto'), 32768);
  assert.equal(parseContextWindow(''), 32768);
  assert.equal(formatTokenCount(4200), '4.2k');
  assert.equal(formatTokenCount(850), '850');

  // max_tokens never exceeds 4096 or full context window
  assert.equal(capOutputMaxTokens(32768, 32768), 4096);
  assert.equal(capOutputMaxTokens(2048, 32768), 2048);
  assert.equal(capOutputMaxTokens(4096, 4096), 1024);

  // Trims oldest middle messages when exceeding 85% of context limit, always keeping system + latest user message
  const bigChunk = 'x'.repeat(2800); // ~800 tokens each at chars/3.5
  const trimmed = trimMessagesToContextBudget({
    systemPrompt: 'System instructions + memories',
    conversationMessages: [
      { role: 'user', content: `old-1 ${bigChunk}` },
      { role: 'assistant', content: `old-a1 ${bigChunk}` },
      { role: 'user', content: `old-2 ${bigChunk}` },
      { role: 'assistant', content: `old-a2 ${bigChunk}` },
      { role: 'user', content: 'Latest user prompt that must survive' },
    ],
    contextWindow: 3000,
    maxTokens: 1000,
  });
  assert.ok(trimmed.droppedCount >= 2);
  assert.equal(trimmed.messages[0].role, 'system');
  assert.equal(trimmed.messages[trimmed.messages.length - 1].role, 'user');
  assert.equal(
    trimmed.messages[trimmed.messages.length - 1].content,
    'Latest user prompt that must survive'
  );
  assert.ok(trimmed.estimatedTotalTokens <= Math.floor(3000 * 0.85));

  const tokens = estimateChatTokens({
    messages: [
      { id: '1', role: 'user', content: 'Hello world from Lumina', createdAt: 1 },
    ],
    memories: [
      { id: 'm1', content: 'Uses Kaggle T4 GPUs', category: 'stack', enabled: true, createdAt: 1, updatedAt: 1 },
    ],
  });
  assert.ok(tokens > 20);
});

test('toolsEngine builds OpenAI schema and executes calculator + datetime safely', async () => {
  const { buildOpenAiToolsSchema, executeClientTool } = await import('../services/toolsEngine');
  const toolSettings = {
    enabledTools: { calculator: true, datetime: true, url_reader: true, web_search: true },
    searchProvider: 'tavily' as const,
    tavilyApiKey: '',
    serperApiKey: '',
  };

  // Multi-source live search tools are exposed with zero API key required
  const schema = buildOpenAiToolsSchema(toolSettings);
  assert.deepEqual(
    schema.map((t) => t.function.name),
    [
      'calculator',
      'get_current_datetime',
      'search_github',
      'search_huggingface',
      'search_wikipedia',
      'search_reddit',
      'web_search',
      'read_webpage',
    ]
  );

  const calcRes = await executeClientTool('calculator', '{"expression":"(5+7)*10"}', toolSettings);
  assert.equal(calcRes.ok, true);
  assert.match(calcRes.output, /120/);

  const dtRes = await executeClientTool('get_current_datetime', '{}', toolSettings);
  assert.equal(dtRes.ok, true);
  assert.match(dtRes.output, /timezone/);

  // URL Reader blocks loopback/private network addresses
  const ssrfRes = await executeClientTool('read_webpage', '{"url":"http://127.0.0.1:8080/secret"}', toolSettings);
  assert.equal(ssrfRes.ok, false);
});

test('streamParser handles orphan </think>, empty delta + message.content fallback, and SSE/JSON bodies', async () => {
  const { extractCompletionFromBody, parseSseLine, parseThinkTags } = await import('./streamParser');

  // Orphan closing </think> (llama.cpp Qwen3 template injecting <think> in prompt)
  const orphan = parseThinkTags('Step 1: analyze carefully\n</think>\nFinal concrete answer.');
  assert.equal(orphan.reasoning, 'Step 1: analyze carefully');
  assert.equal(orphan.content, 'Final concrete answer.');
  assert.equal(orphan.isThinking, false);

  // Empty delta object + populated choice.message.content (non-streaming fallback inside SSE or raw JSON)
  const fallbackDelta = parseSseLine(
    '{"choices":[{"delta":{},"message":{"content":"Answer from message.content"}}]}',
    'chat-completions'
  );
  assert.equal(fallbackDelta.contentDelta, 'Answer from message.content');

  // extractCompletionFromBody handles SSE frames returned even when stream:false was requested
  const sseBody = [
    'data: {"choices":[{"delta":{"content":"Rewritten "}}]}',
    'data: {"choices":[{"delta":{"content":"prompt."}}]}',
    'data: [DONE]',
  ].join('\n');
  const fromSse = extractCompletionFromBody(sseBody, 'chat-completions');
  assert.equal(fromSse.ok, true);
  if (fromSse.ok) {
    assert.equal(fromSse.content, 'Rewritten prompt.');
  }

  // extractCompletionFromBody handles standard JSON response
  const fromJson = extractCompletionFromBody(
    JSON.stringify({ choices: [{ message: { content: 'Direct JSON answer' } }] }),
    'chat-completions'
  );
  assert.equal(fromJson.ok, true);
  if (fromJson.ok) {
    assert.equal(fromJson.content, 'Direct JSON answer');
  }
});

test('storage defaults enforce Projects-only folder, env-only Supabase config, and length-obeying prompts', async () => {
  const {
    BUILTIN_FOLDERS,
    BUILTIN_PERSONAS,
    DEFAULT_AGENT_SETTINGS,
    DEFAULT_AGENT_SYSTEM_PROMPT,
    DEFAULT_BALANCED_ASSISTANT_PROMPT,
    STORAGE_KEYS,
    loadSupabaseConfig,
    resolveAgentSystemPrompt,
  } = await import('./storage');

  assert.deepEqual(
    BUILTIN_FOLDERS.map((f) => f.name),
    ['Projects']
  );

  // Supabase config must never have a localStorage key
  assert.equal('SUPABASE_CONFIG' in STORAGE_KEYS, false);
  const sb = loadSupabaseConfig();
  assert.equal(typeof sb.url, 'string');
  assert.equal(typeof sb.anonKey, 'string');

  // Generous maxTokens + length-obeying balanced default + anti-placeholder optimizer prompt
  assert.ok(DEFAULT_AGENT_SETTINGS.maxTokens >= 3072);
  assert.match(DEFAULT_BALANCED_ASSISTANT_PROMPT, /length|format/i);
  assert.match(DEFAULT_AGENT_SYSTEM_PROMPT, /NEVER insert bracketed placeholders/i);
  assert.match(DEFAULT_AGENT_SYSTEM_PROMPT, /\[Topic\]/);
  assert.equal(
    resolveAgentSystemPrompt(
      "Rewrite the user's message into a clear, efficient prompt that preserves all user intent, nuance, and any explicit length or format instructions (such as 'short answer', 'detailed answer', 'in 2 sentences', or word counts). Return ONLY the rewritten prompt text with no quotes, no preamble, and no explanation."
    ),
    DEFAULT_AGENT_SYSTEM_PROMPT
  );
  assert.equal(resolveAgentSystemPrompt('Custom user rule'), 'Custom user rule');
  assert.equal(BUILTIN_PERSONAS[0].systemPrompt, DEFAULT_BALANCED_ASSISTANT_PROMPT);
});

test('personas remove Study Tutor & Ultra-Concise, include Machiavelli with blank code default, and keep private prompt out of localStorage/backups', async () => {
  const {
    BUILTIN_PERSONAS,
    MACHIAVELLI_PERSONA_ID,
    mergeWithBuiltinPersonas,
    serializeBackup,
    createDefaultEndpoints,
    DEFAULT_AGENT_SETTINGS,
    DEFAULT_APPEARANCE,
  } = await import('./storage');

  const ids = BUILTIN_PERSONAS.map((p) => p.id);
  assert.deepEqual(ids, [
    'persona-default',
    'persona-coding',
    'persona-security',
    'persona-creator',
    'machiavelli',
  ]);
  assert.equal(ids.includes('persona-tutor'), false);
  assert.equal(ids.includes('persona-concise'), false);

  const machiavelli = BUILTIN_PERSONAS.find((p) => p.id === MACHIAVELLI_PERSONA_ID);
  assert.ok(machiavelli);
  assert.equal(machiavelli.name, 'Machiavelli');
  assert.equal(machiavelli.systemPrompt, '');

  // Merging from Supabase (preservePrivatePrompt: true) overlays private prompt while keeping all built-ins
  const fromSupabase = mergeWithBuiltinPersonas(
    [
      { id: 'persona-tutor', name: 'Study Tutor', description: '', systemPrompt: 'old', temperature: 0.6, isBuiltin: true },
      { id: 'persona-concise', name: 'Ultra-Concise', description: '', systemPrompt: 'old', temperature: 0.3, isBuiltin: true },
      { id: 'machiavelli', name: 'Machiavelli', description: '', systemPrompt: 'RUNTIME_ONLY_PROMPT', temperature: 0.7, isBuiltin: true },
    ],
    { preservePrivatePrompt: true }
  );
  assert.equal(fromSupabase.some((p) => p.id === 'persona-tutor' || p.id === 'persona-concise'), false);
  assert.equal(fromSupabase.length, 5);
  assert.equal(
    fromSupabase.find((p) => p.id === 'machiavelli')?.systemPrompt,
    'RUNTIME_ONLY_PROMPT'
  );

  // Merging from localStorage (preservePrivatePrompt: false) never keeps Machiavelli's private prompt
  const fromLocal = mergeWithBuiltinPersonas(fromSupabase, { preservePrivatePrompt: false });
  assert.equal(fromLocal.find((p) => p.id === 'machiavelli')?.systemPrompt, '');

  // Exported backup JSON also scrubs Machiavelli's private prompt
  const exported = serializeBackup({
    endpoints: createDefaultEndpoints(),
    chats: [],
    personas: fromSupabase,
    agentSettings: DEFAULT_AGENT_SETTINGS,
    appearance: DEFAULT_APPEARANCE,
  });
  assert.equal(exported.includes('RUNTIME_ONLY_PROMPT'), false);
});

test('multiUserUtils validates share UUID paths, marketplace limits, feedback limits, and usage stats', async () => {
  const {
    EMPTY_USAGE_STATS,
    FEEDBACK_MAX_CHARS,
    MARKETPLACE_LIMITS,
    computeUsageSummary,
    extractShareIdFromPath,
    isValidUuid,
    recordUsageSample,
    validateFeedbackInput,
    validateMarketplacePersonaInput,
  } = await import('./multiUserUtils');

  const validUuid = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(isValidUuid(validUuid), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(extractShareIdFromPath(`/share/${validUuid}`), validUuid);
  assert.equal(extractShareIdFromPath(`/share/${validUuid}/`), validUuid);
  assert.equal(extractShareIdFromPath('/share/invalid-id'), null);
  assert.equal(extractShareIdFromPath('/share/../../../etc/passwd'), null);
  assert.equal(extractShareIdFromPath('/'), null);

  assert.equal(
    validateMarketplacePersonaInput({
      name: 'Valid Name',
      shortDescription: 'Concise description',
      systemPrompt: 'Act as a sharp assistant.',
      category: 'Coding',
      currentUserPublishedCount: 4,
    }).ok,
    true
  );
  assert.equal(
    validateMarketplacePersonaInput({
      name: 'x'.repeat(MARKETPLACE_LIMITS.MAX_NAME_CHARS + 1),
      shortDescription: 'ok',
      systemPrompt: 'ok',
      category: 'Coding',
      currentUserPublishedCount: 0,
    }).ok,
    false
  );
  assert.equal(
    validateMarketplacePersonaInput({
      name: 'ok',
      shortDescription: 'x'.repeat(MARKETPLACE_LIMITS.MAX_DESCRIPTION_CHARS + 1),
      systemPrompt: 'ok',
      category: 'Coding',
      currentUserPublishedCount: 0,
    }).ok,
    false
  );
  assert.equal(
    validateMarketplacePersonaInput({
      name: 'ok',
      shortDescription: 'ok',
      systemPrompt: 'x'.repeat(MARKETPLACE_LIMITS.MAX_PROMPT_CHARS + 1),
      category: 'Coding',
      currentUserPublishedCount: 0,
    }).ok,
    false
  );
  assert.equal(
    validateMarketplacePersonaInput({
      name: 'ok',
      shortDescription: 'ok',
      systemPrompt: 'ok',
      category: 'Coding',
      currentUserPublishedCount: MARKETPLACE_LIMITS.MAX_PER_USER,
    }).ok,
    false
  );

  assert.equal(
    validateFeedbackInput({ category: 'Bug Report', message: 'Streaming stops on retry.' }).ok,
    true
  );
  assert.equal(validateFeedbackInput({ category: 'Bug Report', message: '   ' }).ok, false);
  assert.equal(
    validateFeedbackInput({ category: 'General', message: 'a'.repeat(FEEDBACK_MAX_CHARS + 1) }).ok,
    false
  );

  let stats = recordUsageSample(EMPTY_USAGE_STATS, {
    tokensAdded: 300,
    tokensPerSecond: 40,
    modelId: 'qwen4-35b-heretic-v3',
    personaName: 'Coding Agent',
  });
  stats = recordUsageSample(stats, {
    tokensAdded: 200,
    tokensPerSecond: 60,
    modelId: 'qwen4-35b-heretic-v3',
    personaName: 'Coding Agent',
  });
  const summary = computeUsageSummary(stats);
  assert.equal(stats.totalMessages, 2);
  assert.equal(stats.totalTokens, 500);
  assert.equal(summary.avgTokensPerSecond, 50);
  assert.equal(summary.topModel, 'qwen4-35b-heretic-v3');
  assert.equal(summary.topPersona, 'Coding Agent');
});

test('image generation endpoint URLs, flexible response parsing, and lightweight Supabase markers work cleanly', async () => {
  const { buildChatUrl, buildHealthUrls, buildImagesUrl } = await import('./endpointUtils');
  const { parseImageJsonPayload } = await import('../services/apiClient');
  const { formatGeneratedImageMarker, parseGeneratedImageMarker } = await import('./imageStore');

  assert.equal(
    buildImagesUrl('https://qwen-img.ngrok-free.app/v1/'),
    'https://qwen-img.ngrok-free.app/v1/images/generations'
  );
  assert.equal(
    buildChatUrl('https://qwen-img.ngrok-free.app/v1', 'image-generation'),
    'https://qwen-img.ngrok-free.app/v1/images/generations'
  );
  assert.deepEqual(buildHealthUrls('https://qwen-img.ngrok-free.app/v1/'), [
    'https://qwen-img.ngrok-free.app/v1/health',
    'https://qwen-img.ngrok-free.app/health',
  ]);

  // 1. OpenAI data[0].b64_json
  const fromB64 = parseImageJsonPayload({ data: [{ b64_json: 'iVBORw0KGgo=' }] });
  assert.deepEqual(fromB64, { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });

  // 2. OpenAI data[0].url
  const fromUrl = parseImageJsonPayload({
    data: [{ url: 'https://qwen-img.ngrok-free.app/files/out.png' }],
  });
  assert.deepEqual(fromUrl, { remoteUrl: 'https://qwen-img.ngrok-free.app/files/out.png' });

  // 3. Simple { image: "<base64>" } fallback
  const fromSimple = parseImageJsonPayload({ image: 'iVBORw0KGgo=' });
  assert.deepEqual(fromSimple, { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });

  // 4. Data URL already prefixed
  const fromPrefixed = parseImageJsonPayload({ image: 'data:image/webp;base64,UklGRg==' });
  assert.deepEqual(fromPrefixed, { dataUrl: 'data:image/webp;base64,UklGRg==' });

  // Lightweight marker round-trip (zero base64 stored in Supabase)
  const marker = formatGeneratedImageMarker('A neon cyberpunk cat riding a skateboard');
  assert.equal(marker, '[Generated image: A neon cyberpunk cat riding a skateboard]');
  assert.equal(parseGeneratedImageMarker(marker), 'A neon cyberpunk cat riding a skateboard');
  assert.equal(parseGeneratedImageMarker('Just a normal text reply'), null);
});

test('sole built-in preset (Qwen4 35B Heretic v3) preserves user URLs, formats subtitles, and respects explicit deletion flag', async () => {
  const {
    PRIMARY_QWEN_ENDPOINT_ID,
    PRIMARY_QWEN_NAME,
    PRIMARY_QWEN_PROVIDER_ID,
    createDefaultEndpoints,
    ensureDefaultEndpoints,
    ensurePrimaryQwenEndpoint,
    formatPresetSubtitle,
    isBuiltinPresetEndpoint,
    isPrimaryQwenEndpoint,
  } = await import('./storage');

  const defaults = createDefaultEndpoints();
  assert.equal(defaults.length, 1);

  const qwen = defaults[0];
  assert.equal(qwen.id, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(qwen.id, 'ep-kaggle-qwen4-heretic-v3');
  assert.equal(qwen.name, PRIMARY_QWEN_NAME);
  assert.equal(qwen.name, 'Qwen4 35B Heretic v3');
  assert.equal(qwen.providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(qwen.providerId, 'kaggle-qwen4-heretic-v3');
  assert.equal(qwen.url, '');
  assert.equal(qwen.apiMode, 'chat-completions');
  assert.equal(qwen.defaultModel, 'qwen4-35b-heretic-v3');
  assert.equal(qwen.contextLength, '32768');
  assert.equal(qwen.apiKey, 'lm-studio');
  assert.equal(qwen.useForNewChats, true);
  assert.equal(qwen.discoverModels, true);
  assert.equal(isPrimaryQwenEndpoint(qwen), true);
  assert.equal(isBuiltinPresetEndpoint(qwen), true);
  assert.equal(formatPresetSubtitle(qwen), 'qwen4-35b-heretic-v3 · 32K');

  // Never overwrites already-saved URLs on the built-in preset
  const withSavedUrls = [{ ...qwen, url: 'https://live-tunnel.ngrok-free.app/v1' }];
  const preserved = ensureDefaultEndpoints(withSavedUrls, {});
  assert.equal(preserved.length, 1);
  assert.equal(preserved[0].url, 'https://live-tunnel.ngrok-free.app/v1');

  // Auto-prepends sole primary endpoint when missing and user did not delete it (sets useForNewChats: false if another default exists)
  const customOnly = [
    {
      id: 'ep-custom',
      name: 'My Groq',
      providerId: 'my-groq',
      url: 'https://api.groq.com/openai/v1',
      apiMode: 'chat-completions' as const,
      defaultModel: 'llama-3.3-70b-versatile',
      discoveredModels: [],
      contextLength: '32768',
      apiKey: 'gsk_test',
      useForNewChats: true,
      discoverModels: true,
      status: 'untested' as const,
    },
  ];
  const ensured = ensureDefaultEndpoints(customOnly, {});
  assert.equal(ensured.length, 2);
  assert.equal(ensured[0].providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(ensured[0].useForNewChats, false);
  assert.equal(ensured[1].providerId, 'my-groq');

  // Respects double-confirmed deletion flag
  const deleted = ensureDefaultEndpoints(customOnly, { primaryQwenDeleted: true });
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].providerId, 'my-groq');

  // Legacy single-preset helper stays compatible
  const afterConfirmedPrimaryDelete = ensurePrimaryQwenEndpoint(customOnly, true);
  assert.equal(afterConfirmedPrimaryDelete.length, 1);
  assert.equal(afterConfirmedPrimaryDelete[0].providerId, 'my-groq');
});

test('One-Time Lifetime License INR service calculates GST, detects RuPay/Visa/Mastercard, validates UPI, generates QR & License ID, and escapes receipts', async () => {
  const {
    BACKEND_URL,
    LUMINA_LIFETIME_PLAN,
    RAZORPAY_KEY_ID,
    RAZORPAY_MERCHANT_DESCRIPTION,
    RAZORPAY_MERCHANT_NAME,
    buildLicenseReceiptHtml,
    buildUpiDeepLink,
    buildUpiQrMatrix,
    calculateLifetimeOrderSummary,
    detectIndianCardNetwork,
    formatInr,
    generateLicenseId,
    validateUpiId,
  } = await import('../services/paymentService');
  const { DEFAULT_LICENSE_STATE } = await import('./storage');

  assert.equal(BACKEND_URL, 'https://lumina-payment-backend.onrender.com');
  assert.equal(typeof RAZORPAY_KEY_ID, 'string');
  assert.notEqual(RAZORPAY_KEY_ID, 'PASTE_YOUR_RZP_LIVE_KEY_ID');
  assert.equal(RAZORPAY_MERCHANT_NAME, 'Taryxon Ventures');
  assert.equal(RAZORPAY_MERCHANT_DESCRIPTION, 'Lumina AI — Lifetime Access (One-Time)');
  assert.equal(DEFAULT_LICENSE_STATE.paymentMode, 'live');
  assert.equal(DEFAULT_LICENSE_STATE.backendUrl, 'https://lumina-payment-backend.onrender.com');

  assert.equal(LUMINA_LIFETIME_PLAN.id, 'lumina-lifetime-inr');
  assert.equal(LUMINA_LIFETIME_PLAN.priceInr, 159);

  // Default order summary: ₹159 base + ₹4 GST & Gateway Charge = ₹163 (16300 paise)
  const summary = calculateLifetimeOrderSummary();
  assert.equal(summary.originalBaseInr, 159);
  assert.equal(summary.discountPercent, 0);
  assert.equal(summary.subtotalInr, 159);
  assert.equal(summary.gstInr, 4);
  assert.equal(summary.platformFeeInr, 0);
  assert.equal(summary.totalInr, 163);
  assert.equal(summary.amountPaise, 16300);
  assert.equal(formatInr(159, false), '₹159');
  assert.equal(formatInr(163, false), '₹163');

  // 50% off referral: ₹80 base + ₹2 GST & Gateway Charge (2.36% rounded up) = ₹82 (8200 paise)
  const halfSummary = calculateLifetimeOrderSummary(LUMINA_LIFETIME_PLAN, 50);
  assert.equal(halfSummary.subtotalInr, 80);
  assert.equal(halfSummary.gstInr, 2);
  assert.equal(halfSummary.totalInr, 82);
  assert.equal(halfSummary.amountPaise, 8200);

  // 100% off referral: ₹0 base + ₹0 GST & Gateway Charge = ₹0 (0 paise)
  const freeSummary = calculateLifetimeOrderSummary(LUMINA_LIFETIME_PLAN, 100);
  assert.equal(freeSummary.subtotalInr, 0);
  assert.equal(freeSummary.gstInr, 0);
  assert.equal(freeSummary.totalInr, 0);
  assert.equal(freeSummary.amountPaise, 0);

  // Indian Card Network detection (RuPay, Visa, Mastercard)
  assert.equal(detectIndianCardNetwork('6074 8812 3456 7890'), 'RuPay');
  assert.equal(detectIndianCardNetwork('6521 1234 5678 9012'), 'RuPay');
  assert.equal(detectIndianCardNetwork('8190 1234 5678 9012'), 'RuPay');
  assert.equal(detectIndianCardNetwork('4111 1111 1111 1111'), 'Visa');
  assert.equal(detectIndianCardNetwork('5200 8282 8282 8210'), 'Mastercard');
  assert.equal(detectIndianCardNetwork('2221 0012 3456 7890'), 'Mastercard');
  assert.equal(detectIndianCardNetwork('3782 8224 6310 005'), 'Unknown');

  // UPI ID validation
  assert.equal(validateUpiId('aarav@okaxis'), true);
  assert.equal(validateUpiId('priya.sharma@ybl'), true);
  assert.equal(validateUpiId('invalid-upi'), false);
  assert.equal(validateUpiId(''), false);

  // UPI deep link, deterministic 21x21 QR matrix, and License ID format
  const uri = buildUpiDeepLink('order_demo_123');
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('cu=INR'));
  assert.ok(uri.includes('am=163.00'));
  const halfUri = buildUpiDeepLink('order_demo_half', LUMINA_LIFETIME_PLAN, 50);
  assert.ok(halfUri.includes('am=82.00'));
  const qr = buildUpiQrMatrix(uri);
  assert.equal(qr.length, 21);
  assert.equal(qr[0].length, 21);

  const licId = generateLicenseId();
  assert.ok(/^LUM-LIFE-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(licId));

  // GST receipt HTML strictly escapes dynamic content against XSS
  const html = buildLicenseReceiptHtml({
    id: 'lic_rec_1',
    licenseId: 'LUM-LIFE-AB12-CD34',
    invoiceNumber: 'LUM-LIFE-2026-0001',
    orderId: 'order_<script>alert(1)</script>',
    paymentId: 'pay_demo_999',
    planId: 'lumina-lifetime-inr',
    planName: 'Lumina Lifetime Access',
    subtotalInr: 80,
    gstInr: 2,
    platformFeeInr: 0,
    totalInr: 82,
    currency: 'INR',
    method: 'upi',
    methodLabel: 'UPI · <img src=x onerror=alert(1)>@okaxis',
    referralCode: 'HALF50<b>',
    discountPercent: 50,
    status: 'Paid',
    mode: 'live',
    createdAt: Date.now(),
  });
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.equal(html.includes('HALF50<b>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('HALF50&lt;b&gt;'));
  assert.ok(html.includes('GST &amp; Gateway Charge'));
  assert.ok(html.includes('LUM-LIFE-AB12-CD34'));
  assert.ok(html.includes('Lifetime Active'));
});

test('formatSupabaseAuthError preserves exact auth codes and returns actionable guidance', async () => {
  const { formatSupabaseAuthError } = await import('../services/supabaseClient');

  const unconfirmed = formatSupabaseAuthError({
    message: 'Email not confirmed',
    code: 'email_not_confirmed',
  });
  assert.equal(unconfirmed.code, 'email_not_confirmed');
  assert.ok(unconfirmed.message.includes('Email not confirmed'));
  assert.ok(unconfirmed.message.includes('Resend confirmation email'));

  const duplicate = formatSupabaseAuthError({
    message: 'User already registered',
    code: 'user_already_exists',
  });
  assert.equal(duplicate.code, 'user_already_exists');
  assert.ok(duplicate.message.includes('already exists'));

  const badCreds = formatSupabaseAuthError({
    message: 'Invalid login credentials',
    code: 'invalid_credentials',
  });
  assert.equal(badCreds.code, 'invalid_credentials');
  assert.ok(badCreds.message.includes('Invalid login credentials'));

  const rateLimited = formatSupabaseAuthError({
    message: 'Email rate limit exceeded',
    status: 429,
    code: 'over_email_send_rate_limit',
  });
  assert.equal(rateLimited.code, 'rate_limited');
  assert.ok(rateLimited.message.includes('60 seconds'));

  const expired = formatSupabaseAuthError({
    message: 'Email link is invalid or has expired',
    code: 'otp_expired',
  });
  assert.equal(expired.code, 'otp_expired');
  assert.ok(expired.message.includes('expired'));

  const network = formatSupabaseAuthError(new TypeError('Failed to fetch'));
  assert.equal(network.code, 'network_error');
  assert.ok(network.message.toLowerCase().includes('internet connection'));
  assert.equal(network.message.includes('VITE_SUPABASE_ANON_KEY'), false);
  assert.equal(network.message.includes('VITE_SUPABASE_URL'), false);
});

test('normalizeCloudLicense and mergeCloudLicenses preserve unlocked lifetime license across incognito/browsers and respect newer explicit revocations', async () => {
  const { mergeCloudLicenses, normalizeCloudLicense } = await import('../services/supabaseClient');

  const metaLicense = normalizeCloudLicense({
    unlocked: true,
    licenseId: 'LUM-LIFE-2026-ABCD-1234',
    unlockedAt: 1700000000000,
    updatedAt: 1700000000000,
    activeReceipt: {
      id: 'rec_1',
      licenseId: 'LUM-LIFE-2026-ABCD-1234',
      invoiceNumber: 'LUM-LIFE-2026-0001',
      orderId: 'FREE-LUMINA100-K8V3',
      paymentId: 'FREE-LUMINA100-K8V3',
      planId: 'lumina-lifetime-inr',
      planName: 'Lumina Lifetime Access',
      subtotalInr: 0,
      gstInr: 0,
      platformFeeInr: 0,
      totalInr: 0,
      currency: 'INR',
      method: 'referral_100',
      methodLabel: '100% Off Referral (LUMINA100-K8V3)',
      referralCode: 'LUMINA100-K8V3',
      discountPercent: 100,
      status: 'Paid',
      mode: 'live',
      createdAt: 1700000000000,
    },
  });

  assert.ok(metaLicense);
  assert.equal(metaLicense.unlocked, true);
  assert.equal(metaLicense.licenseId, 'LUM-LIFE-2026-ABCD-1234');
  assert.equal(metaLicense.attempts.length, 1);

  // Older locked user_settings row must NOT overwrite newer unlocked auth metadata
  const olderLockedSettings = normalizeCloudLicense({
    unlocked: false,
    licenseId: null,
    updatedAt: 1699999999000,
    attempts: [],
  });
  const merged = mergeCloudLicenses(olderLockedSettings, metaLicense);
  assert.ok(merged);
  assert.equal(merged.unlocked, true);
  assert.equal(merged.licenseId, 'LUM-LIFE-2026-ABCD-1234');

  // Newer explicit reset/revocation overrides older unlocked record while preserving attempt history
  const newerRevoked = normalizeCloudLicense({
    unlocked: false,
    licenseId: null,
    updatedAt: 1700000500000,
    attempts: [],
  });
  const mergedRevoked = mergeCloudLicenses(newerRevoked, metaLicense);
  assert.ok(mergedRevoked);
  assert.equal(mergedRevoked.unlocked, false);
  assert.equal(mergedRevoked.licenseId, null);
  assert.equal(mergedRevoked.attempts.length, 1);

  // Malformed unlocked=true with missing licenseId is never treated as unlocked
  const malformed = normalizeCloudLicense({ unlocked: true, licenseId: '' });
  assert.equal(malformed?.unlocked, false);
  assert.equal(malformed?.licenseId, null);
  assert.equal(normalizeCloudLicense(null), null);
});

test('self-learn memory engine distills facts, resolves contradictions, budgets context, and reconciles consolidation', async () => {
  const {
    MEMORY_PROMPT_LIMITS,
    applyMemoryLearningOperations,
    cleanMemoryFact,
    isValidEnduringMemory,
    normalizeMemoryCategory,
    reconcileConsolidatedMemories,
    selectMemoriesForPrompt,
  } = await import('./memoryUtils');
  const { parseLearnedMemoryOperations } = await import('../services/apiClient');

  // 1. Telegraphic distillation & secret/noise filtering
  assert.equal(cleanMemoryFact('  - The user prefers concise TypeScript answers. '), 'Prefers concise TypeScript answers');
  assert.equal(cleanMemoryFact('Remember: The user is building Lumina AI'), 'Building Lumina AI');
  assert.equal(normalizeMemoryCategory('Tech Stack'), 'stack');
  assert.equal(normalizeMemoryCategory('correction'), 'rule');
  assert.equal(isValidEnduringMemory('sk-proj-1234567890abcdefghij'), false);
  assert.equal(isValidEnduringMemory('User said hello'), false);
  assert.equal(isValidEnduringMemory('Prefers short answers'), true);

  // 2. Parsing structured JSON from model output (including <think> strip)
  const ops = parseLearnedMemoryOperations(
    `<think>evaluating turn</think>
    [
      {"action":"update","category":"preference","content":"Prefers ultra-concise bullet replies","replaces":"Prefers detailed essays"},
      {"action":"add","category":"rule","content":"Always verify TypeScript builds before finishing","replaces":null},
      {"action":"add","category":"stack","content":"API key is sk-live-secret999999999","replaces":null}
    ]`
  );
  assert.equal(ops.length, 2);
  assert.equal(ops[0].action, 'update');
  assert.equal(ops[0].category, 'preference');
  assert.equal(ops[1].category, 'rule');

  // 3. In-place contradiction/update replacement without duplicate growth
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;
  const existing = [
    {
      id: 'mem-old-1',
      content: 'Prefers detailed essays',
      category: 'preference',
      enabled: true,
      createdAt: 100,
      updatedAt: 100,
    },
    {
      id: 'mem-disabled',
      content: 'Old disabled note',
      category: 'profile',
      enabled: false,
      createdAt: 90,
      updatedAt: 90,
    },
  ];
  const applied = applyMemoryLearningOperations({
    existing,
    operations: ops,
    createIdFn: nextId,
    now: 5000,
  });
  assert.equal(applied.updatedCount, 1);
  assert.equal(applied.addedCount, 1);
  assert.equal(applied.nextMemories.find((m) => m.id === 'mem-old-1')?.content, 'Prefers ultra-concise bullet replies');

  // 4. Context Budget Selection ranks relevant stack/projects + core rules within cap
  const manyMemories = Array.from({ length: 24 }, (_, idx) => ({
    id: `m-${idx}`,
    content:
      idx === 19
        ? 'Building Lumina Razorpay INR checkout backend on Render'
        : idx === 0
          ? 'Always keep answers short and direct'
          : `Unrelated archived topic number ${idx} with extra words for token weight`,
    category: idx === 0 ? 'rule' : idx === 19 ? 'project' : 'project',
    enabled: true,
    createdAt: 1000 + idx,
    updatedAt: 1000 + idx,
  }));
  const selected = selectMemoriesForPrompt(manyMemories, 'Fix my Razorpay INR checkout issue');
  assert.ok(selected.length <= MEMORY_PROMPT_LIMITS.MAX_ITEMS_PER_PROMPT);
  assert.equal(selected.some((m) => m.id === 'm-0'), true);
  assert.equal(selected.some((m) => m.id === 'm-19'), true);

  // 5. Consolidation reconciliation keeps disabled memories and lists obsolete IDs for deletion
  const reconciled = reconcileConsolidatedMemories({
    existing: applied.nextMemories,
    refinedItems: [
      { category: 'preference', content: 'Prefers ultra-concise bullet replies' },
    ],
    createIdFn: nextId,
    now: 9000,
  });
  assert.equal(reconciled.afterEnabledCount, 1);
  assert.equal(reconciled.deletedIds.length, 1);
  assert.equal(reconciled.nextMemories.some((m) => m.id === 'mem-disabled'), true);
});

test('localStorage migration upgrades legacy Qwen models and repairs stale image-mode primary endpoints while preserving URLs', async () => {
  const {
    DEFAULT_CONTEXT_WINDOW_STR,
    DEFAULT_MODEL_ID,
    PRIMARY_QWEN_ENDPOINT_ID,
    PRIMARY_QWEN_NAME,
    PRIMARY_QWEN_PROVIDER_ID,
    isLegacyQwenModelId,
    migrateChats,
    migrateEndpoints,
    repairPrimaryEndpoint,
  } = await import('./storage');

  const legacyModel = ['hui' + 'hui', 'qwen' + '3.8', ['2', '7b'].join('')].join('-');
  const legacyUnbound = 'qwen4-35b-a3b-unbound';
  const legacyImagePreset = ['qwen', 'image', '2.1', 'turbo'].join('-');
  const legacyContext = String(48 * 1024);
  const legacyProviderId = ['kaggle', 'qwen', ['2', '7b'].join('')].join('-');
  const legacyEndpointId = `ep-${legacyProviderId}`;
  const legacyName = ['Kaggle', 'Qwen', ['2', '7B'].join('')].join(' ');
  const savedUrl = 'https://my-session.ngrok-free.app/v1';

  assert.equal(isLegacyQwenModelId(legacyModel), true);
  assert.equal(isLegacyQwenModelId(legacyUnbound), true);
  assert.equal(isLegacyQwenModelId('qwen4-35b-heretic-v3'), false);

  const epRes = migrateEndpoints([
    {
      id: legacyEndpointId,
      name: legacyName,
      providerId: legacyProviderId,
      url: savedUrl,
      apiMode: 'chat-completions',
      defaultModel: legacyModel,
      discoveredModels: [legacyModel, 'custom-other-model'],
      contextLength: legacyContext,
      apiKey: 'lm-studio',
      useForNewChats: true,
      discoverModels: true,
      status: 'connected',
    },
    {
      id: `ep-${legacyImagePreset.replace(/\./g, '-')}`,
      name: 'Legacy Image Preset',
      providerId: legacyImagePreset,
      url: '',
      apiMode: 'image-generation',
      defaultModel: legacyImagePreset,
      discoveredModels: [],
      contextLength: 'Auto',
      apiKey: 'lm-studio',
      useForNewChats: false,
      discoverModels: true,
      status: 'untested',
    },
  ]);

  assert.equal(epRes.changed, true);
  assert.deepEqual(epRes.removedIds, [`ep-${legacyImagePreset.replace(/\./g, '-')}`]);
  assert.deepEqual(epRes.replacedIds, [legacyEndpointId]);
  assert.equal(epRes.endpoints.length, 1);
  assert.equal(epRes.endpoints[0].id, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(epRes.endpoints[0].name, PRIMARY_QWEN_NAME);
  assert.equal(epRes.endpoints[0].providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(epRes.endpoints[0].apiMode, 'chat-completions');
  assert.equal(epRes.endpoints[0].defaultModel, DEFAULT_MODEL_ID);
  assert.equal(epRes.endpoints[0].contextLength, DEFAULT_CONTEXT_WINDOW_STR);
  assert.equal(epRes.endpoints[0].url, savedUrl);
  assert.deepEqual(epRes.endpoints[0].discoveredModels, [DEFAULT_MODEL_ID, 'custom-other-model']);

  // Repairs kaggle-qwen4-heretic-v3 corrupted with leftover image-generation fields while preserving saved URL and custom API key
  const brokenPrimaryRes = migrateEndpoints([
    {
      id: PRIMARY_QWEN_ENDPOINT_ID,
      name: PRIMARY_QWEN_NAME,
      providerId: PRIMARY_QWEN_PROVIDER_ID,
      url: savedUrl,
      apiMode: 'image-generation',
      defaultModel: legacyImagePreset,
      discoveredModels: [legacyImagePreset],
      contextLength: 'Auto',
      defaultImageSize: '1024x1024',
      apiKey: 'custom-secret-key',
      useForNewChats: false,
      discoverModels: false,
      isFallback: true,
      status: 'connected',
    },
  ]);
  assert.equal(brokenPrimaryRes.changed, true);
  assert.equal(brokenPrimaryRes.endpoints.length, 1);
  const fixedPrimary = brokenPrimaryRes.endpoints[0];
  assert.equal(fixedPrimary.id, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(fixedPrimary.name, 'Qwen4 35B Heretic v3');
  assert.equal(fixedPrimary.providerId, 'kaggle-qwen4-heretic-v3');
  assert.equal(fixedPrimary.apiMode, 'chat-completions');
  assert.equal(fixedPrimary.defaultModel, 'qwen4-35b-heretic-v3');
  assert.deepEqual(fixedPrimary.discoveredModels, ['qwen4-35b-heretic-v3']);
  assert.equal(fixedPrimary.contextLength, '32768');
  assert.equal(fixedPrimary.defaultImageSize, undefined);
  assert.equal(fixedPrimary.apiKey, 'custom-secret-key');
  assert.equal(fixedPrimary.useForNewChats, true);
  assert.equal(fixedPrimary.discoverModels, true);
  assert.equal(fixedPrimary.isFallback, false);
  assert.equal(fixedPrimary.url, savedUrl);

  // Also repairs even when apiKey was blank and force-restores via repairPrimaryEndpoint
  const restored = repairPrimaryEndpoint(
    { ...fixedPrimary, apiKey: '', discoveredModels: ['extra-model'] },
    { forceResetDiscovered: true }
  );
  assert.equal(restored.apiKey, 'lm-studio');
  assert.deepEqual(restored.discoveredModels, ['qwen4-35b-heretic-v3']);
  assert.equal(restored.url, savedUrl);

  // Upgrades previous kaggle-qwen4-35b / 131072 in place while keeping custom user-configured image tunnel
  const prevPrimaryRes = migrateEndpoints([
    {
      ...epRes.endpoints[0],
      id: 'ep-kaggle-qwen4-35b',
      providerId: 'kaggle-qwen4-35b',
      name: 'Qwen4 35B Unbound',
      defaultModel: legacyUnbound,
      contextLength: String(128 * 1024),
      apiKey: '',
    },
    {
      id: 'ep-custom-image',
      name: 'My Image Tunnel',
      providerId: 'my-image-tunnel',
      url: 'https://my-img.ngrok-free.app/v1',
      apiMode: 'image-generation',
      defaultModel: 'custom-image-model',
      discoveredModels: [],
      contextLength: 'Auto',
      apiKey: 'lm-studio',
      useForNewChats: false,
      discoverModels: true,
      status: 'connected',
    },
  ]);
  assert.equal(prevPrimaryRes.changed, true);
  assert.deepEqual(prevPrimaryRes.removedIds, []);
  assert.deepEqual(prevPrimaryRes.replacedIds, ['ep-kaggle-qwen4-35b']);
  assert.equal(prevPrimaryRes.endpoints.length, 2);
  assert.equal(prevPrimaryRes.endpoints[0].id, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(prevPrimaryRes.endpoints[0].providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(prevPrimaryRes.endpoints[0].name, PRIMARY_QWEN_NAME);
  assert.equal(prevPrimaryRes.endpoints[0].defaultModel, DEFAULT_MODEL_ID);
  assert.equal(prevPrimaryRes.endpoints[0].contextLength, '32768');
  assert.equal(prevPrimaryRes.endpoints[0].apiKey, 'lm-studio');
  assert.equal(prevPrimaryRes.endpoints[0].url, savedUrl);
  assert.equal(prevPrimaryRes.endpoints[1].url, 'https://my-img.ngrok-free.app/v1');

  const chatRes = migrateChats([
    {
      id: 'chat-1',
      title: 'Old chat',
      endpointId: legacyEndpointId,
      modelId: legacyModel,
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'msg-1',
          role: 'assistant',
          content: 'hi',
          modelId: legacyModel,
          endpointName: legacyName,
          createdAt: 1500,
        },
      ],
    },
  ]);

  assert.equal(chatRes.changed, true);
  assert.equal(chatRes.chats[0].endpointId, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(chatRes.chats[0].modelId, DEFAULT_MODEL_ID);
  assert.equal(chatRes.chats[0].messages[0].modelId, DEFAULT_MODEL_ID);
  assert.equal(chatRes.chats[0].messages[0].endpointName, PRIMARY_QWEN_NAME);
});

test('hybrid thinking mode cycles off/low/high, resolves sampling defaults, and respects manual overrides', async () => {
  const {
    DEFAULT_AGENT_SETTINGS,
    cycleThinkingMode,
    normalizeAgentSettings,
    resolveChatSampling,
  } = await import('./storage');

  assert.equal(cycleThinkingMode('off'), 'low');
  assert.equal(cycleThinkingMode('low'), 'high');
  assert.equal(cycleThinkingMode('high'), 'off');

  const fast = resolveChatSampling({ ...DEFAULT_AGENT_SETTINGS, thinkingMode: 'off' });
  assert.equal(fast.reasoningEffort, 'off');
  assert.equal(fast.enableThinking, false);
  assert.equal(fast.temperature, 1.0);
  assert.equal(fast.topP, 0.95);
  assert.equal(fast.topK, 20);
  assert.equal(fast.repeatPenalty, 1.0);

  const think = resolveChatSampling({ ...DEFAULT_AGENT_SETTINGS, thinkingMode: 'low' });
  assert.equal(think.reasoningEffort, 'low');
  assert.equal(think.enableThinking, true);
  assert.equal(think.temperature, 0.7);
  assert.equal(think.topP, 0.95);
  assert.equal(think.topK, 20);
  assert.equal(think.repeatPenalty, 1.0);

  const deep = resolveChatSampling({ ...DEFAULT_AGENT_SETTINGS, thinkingMode: 'high' });
  assert.equal(deep.reasoningEffort, 'high');
  assert.equal(deep.enableThinking, true);
  assert.equal(deep.temperature, 1.0);
  assert.equal(deep.topP, 0.95);
  assert.equal(deep.topK, 20);
  assert.equal(deep.repeatPenalty, 1.0);

  // Respect explicit manual overrides while keeping repeat_penalty=1.0 when stale 1.08 was saved
  const manual = resolveChatSampling({
    ...DEFAULT_AGENT_SETTINGS,
    thinkingMode: 'high',
    manualTemperature: 0.45,
    manualTopP: 0.88,
    repeatPenalty: 1.08,
  });
  assert.equal(manual.temperature, 0.45);
  assert.equal(manual.topP, 0.88);
  assert.equal(manual.repeatPenalty, 1.0);

  const normalizedLegacy = normalizeAgentSettings({ repeatPenalty: 1.08 }, null);
  assert.equal(normalizedLegacy.repeatPenalty, 1.0);
  assert.equal(normalizedLegacy.thinkingMode, 'off');
});

test('buildPayload formats chat_template_kwargs and OpenAI Vision multimodal content without returning old reasoning', async () => {
  const { buildPayload } = await import('../services/apiClient');
  const { buildUserMessageWireContent } = await import('./fileParser');
  const { trimMessagesToContextBudget } = await import('./tokenUtils');

  const { createPrimaryQwenEndpoint } = await import('./storage');

  const multimodal = buildUserMessageWireContent('Describe what is in this screenshot', [
    {
      id: 'att-img-1',
      name: 'screen.jpg',
      size: 2048,
      type: 'image/jpeg',
      content: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      isImage: true,
    },
  ]);

  assert.ok(Array.isArray(multimodal));
  assert.deepEqual(multimodal, [
    { type: 'text', text: 'Describe what is in this screenshot' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' } },
  ]);

  const trimmed = trimMessagesToContextBudget({
    systemPrompt: 'System',
    conversationMessages: [
      { role: 'user', content: 'Previous question' },
      { role: 'assistant', content: 'Clean assistant answer' },
      { role: 'user', content: multimodal },
    ],
    contextWindow: 32768,
    maxTokens: 3072,
  });
  assert.equal(trimmed.messages.length, 4);
  assert.ok(trimmed.estimatedTotalTokens >= 1024);

  const payload = buildPayload(createPrimaryQwenEndpoint(true), 'qwen4-35b-heretic-v3', trimmed.messages, {
    temperature: 1.0,
    topP: 0.95,
    topK: 20,
    maxTokens: 3072,
    repeatPenalty: 1.0,
    enableThinking: false,
    reasoningEffort: 'off',
    stream: true,
  });

  assert.equal(payload.model, 'qwen4-35b-heretic-v3');
  assert.equal(payload.temperature, 1.0);
  assert.equal(payload.top_p, 0.95);
  assert.equal(payload.top_k, 20);
  assert.equal(payload.repeat_penalty, 1.0);
  assert.deepEqual(payload.chat_template_kwargs, {
    reasoning_effort: 'off',
    enable_thinking: false,
  });
  const sentMessages = payload.messages as Array<Record<string, unknown>>;
  assert.equal(sentMessages.some((m) => 'reasoning_content' in m || 'reasoning' in m), false);
});

test('multi-user localStorage and IndexedDB isolation strictly namespaces keys by user ID and purges legacy globals', async () => {
  const {
    STORAGE_KEYS,
    clearLocalUserData,
    getScopedStorageKey,
    loadChats,
    purgeLegacyGlobalStorageKeys,
    saveChats,
    setActiveStorageUserId,
    setStorageSupabaseMode,
  } = await import('./storage');
  const {
    getCachedGeneratedImage,
    getScopedImageKey,
    saveGeneratedImage,
    setActiveImageStoreUserId,
    setImageStoreSupabaseMode,
  } = await import('./imageStore');

  const backing = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return backing.size;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    clear() {
      backing.clear();
    },
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: mockLocalStorage };

  try {
    setStorageSupabaseMode(true);
    setImageStoreSupabaseMode(true);
    setActiveStorageUserId(null);
    setActiveImageStoreUserId(null);

    // Signed-out Supabase mode refuses un-namespaced global reads/writes
    assert.equal(getScopedStorageKey(STORAGE_KEYS.CHATS), null);
    assert.equal(getScopedImageKey('msg-1'), null);
    saveChats([
      {
        id: 'ghost-chat',
        title: 'Should not persist',
        endpointId: 'ep-1',
        modelId: 'm-1',
        createdAt: 1,
        updatedAt: 1,
        messages: [],
      },
    ]);
    assert.equal(backing.size, 0);

    // Seed a legacy un-namespaced global key + two distinct users
    backing.set(STORAGE_KEYS.CHATS, '[{"id":"legacy"}]');
    backing.set('lumina_supabase_config_v1', '{"url":"legacy"}');
    purgeLegacyGlobalStorageKeys();
    assert.equal(backing.has(STORAGE_KEYS.CHATS), false);
    assert.equal(backing.has('lumina_supabase_config_v1'), false);

    assert.equal(getScopedStorageKey(STORAGE_KEYS.CHATS, 'user-a'), 'lumina:user-a:chats');
    assert.equal(getScopedStorageKey(STORAGE_KEYS.ENDPOINTS, 'user-b'), 'lumina:user-b:endpoints');
    assert.equal(getScopedImageKey('msg-1', 'user-a'), 'user-a:msg-1');
    assert.equal(getScopedImageKey('msg-1', 'user-b'), 'user-b:msg-1');

    saveChats(
      [
        {
          id: 'chat-a',
          title: 'Private A',
          endpointId: 'ep-a',
          modelId: 'qwen4-35b-heretic-v3',
          createdAt: 1,
          updatedAt: 2,
          messages: [],
        },
      ],
      'user-a'
    );
    saveChats(
      [
        {
          id: 'chat-b',
          title: 'Private B',
          endpointId: 'ep-b',
          modelId: 'qwen4-35b-heretic-v3',
          createdAt: 3,
          updatedAt: 4,
          messages: [],
        },
      ],
      'user-b'
    );

    assert.equal(loadChats('user-a')[0]?.id, 'chat-a');
    assert.equal(loadChats('user-b')[0]?.id, 'chat-b');

    // Clearing User A wipes User A only and preserves User B
    clearLocalUserData('user-a');
    assert.equal(loadChats('user-a').length, 0);
    assert.equal(loadChats('user-b')[0]?.id, 'chat-b');

    // Image memory cache strictly isolates users and clears on user switch
    setActiveImageStoreUserId('user-a');
    await saveGeneratedImage('img-1', 'data:image/png;base64,USER_A');
    assert.equal(getCachedGeneratedImage('img-1'), 'data:image/png;base64,USER_A');

    setActiveImageStoreUserId('user-b');
    assert.equal(getCachedGeneratedImage('img-1'), null);
    assert.equal(getCachedGeneratedImage('img-1', 'user-a'), null);

    // Non-Supabase offline mode still uses lumina:local:* namespace (never raw global keys)
    setStorageSupabaseMode(false);
    setActiveStorageUserId(null);
    assert.equal(getScopedStorageKey(STORAGE_KEYS.CHATS), 'lumina:local:chats');
  } finally {
    setStorageSupabaseMode(false);
    setImageStoreSupabaseMode(false);
    setActiveStorageUserId(null);
    setActiveImageStoreUserId(null);
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('dedupeEndpoints prevents duplicate id and provider_id conflict keys and merges by priority', async () => {
  const {
    DEFAULT_MODEL_ID,
    PRIMARY_QWEN_ENDPOINT_ID,
    PRIMARY_QWEN_NAME,
    PRIMARY_QWEN_PROVIDER_ID,
    dedupeEndpoints,
    migrateEndpoints,
  } = await import('./storage');

  // 1. Multiple old default endpoints migrate into ONE unique row with all discarded IDs reported
  const multiLegacy = migrateEndpoints([
    {
      id: 'ep-kaggle-qwen-27b',
      name: 'Legacy 1',
      providerId: 'kaggle-qwen-27b',
      url: '',
      apiMode: 'chat-completions',
      defaultModel: 'huihui-qwen3.8-27b',
      discoveredModels: ['huihui-qwen3.8-27b'],
      contextLength: '49152',
      apiKey: 'lm-studio',
      useForNewChats: false,
      discoverModels: true,
      status: 'untested',
    },
    {
      id: 'ep-kaggle-qwen4-35b',
      name: 'Legacy 2',
      providerId: 'kaggle-qwen4-35b',
      url: 'https://live-tunnel.ngrok-free.app/v1',
      apiMode: 'chat-completions',
      defaultModel: 'qwen4-35b-a3b-unbound',
      discoveredModels: ['qwen4-35b-a3b-unbound'],
      contextLength: '131072',
      apiKey: 'custom-key',
      useForNewChats: true,
      discoverModels: true,
      status: 'connected',
    },
    {
      id: PRIMARY_QWEN_ENDPOINT_ID,
      name: PRIMARY_QWEN_NAME,
      providerId: PRIMARY_QWEN_PROVIDER_ID,
      url: '',
      apiMode: 'image-generation',
      defaultModel: 'old-image-model',
      discoveredModels: ['old-image-model'],
      contextLength: 'Auto',
      apiKey: 'lm-studio',
      useForNewChats: false,
      discoverModels: true,
      status: 'untested',
    },
  ]);

  assert.equal(multiLegacy.changed, true);
  assert.equal(multiLegacy.endpoints.length, 1);
  assert.equal(multiLegacy.endpoints[0].id, PRIMARY_QWEN_ENDPOINT_ID);
  assert.equal(multiLegacy.endpoints[0].providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(multiLegacy.endpoints[0].url, 'https://live-tunnel.ngrok-free.app/v1');
  assert.equal(multiLegacy.endpoints[0].apiMode, 'chat-completions');
  assert.equal(multiLegacy.endpoints[0].defaultModel, DEFAULT_MODEL_ID);
  assert.equal(multiLegacy.endpoints[0].contextLength, '32768');
  assert.equal(multiLegacy.endpoints[0].apiKey, 'custom-key');
  assert.equal(multiLegacy.endpoints[0].useForNewChats, true);
  assert.deepEqual(
    multiLegacy.replacedIds.sort(),
    ['ep-kaggle-qwen-27b', 'ep-kaggle-qwen4-35b'].sort()
  );

  // 2. Case-insensitive providerId collision with different IDs keeps non-empty URL & chat-completions and returns duplicate ID
  const dupByProvider = dedupeEndpoints([
    {
      id: 'ep-dup-empty',
      name: PRIMARY_QWEN_NAME,
      providerId: '  KAGGLE-QWEN4-HERETIC-V3  ',
      url: '',
      apiMode: 'image-generation',
      defaultModel: 'some-image-model',
      discoveredModels: [],
      contextLength: 'Auto',
      apiKey: '',
      useForNewChats: false,
      discoverModels: true,
      status: 'untested',
    },
    {
      id: 'ep-dup-active',
      name: PRIMARY_QWEN_NAME,
      providerId: 'kaggle-qwen4-heretic-v3',
      url: 'https://active.ngrok-free.app/v1',
      apiMode: 'chat-completions',
      defaultModel: DEFAULT_MODEL_ID,
      discoveredModels: [DEFAULT_MODEL_ID],
      contextLength: '32768',
      apiKey: 'lm-studio',
      useForNewChats: true,
      discoverModels: true,
      status: 'connected',
    },
  ]);

  assert.equal(dupByProvider.changed, true);
  assert.equal(dupByProvider.endpoints.length, 1);
  assert.equal(dupByProvider.endpoints[0].id, 'ep-dup-active');
  assert.equal(dupByProvider.endpoints[0].url, 'https://active.ngrok-free.app/v1');
  assert.equal(dupByProvider.endpoints[0].apiMode, 'chat-completions');
  assert.deepEqual(dupByProvider.removedIds, ['ep-dup-empty']);

  // 3. Bridge collision (row C matches A by id and B by providerId) merges all 3 into 1 row
  const bridged = dedupeEndpoints(
    [
      {
        id: 'ep-a',
        name: 'Custom A',
        providerId: 'prov-a',
        url: 'https://a.example/v1',
        apiMode: 'image-generation',
        defaultModel: 'img-a',
        discoveredModels: [],
        contextLength: 'Auto',
        apiKey: '',
        useForNewChats: false,
        discoverModels: true,
        status: 'untested',
      },
      {
        id: 'ep-b',
        name: 'Custom B',
        providerId: 'prov-b',
        url: 'https://b.example/v1',
        apiMode: 'chat-completions',
        defaultModel: 'chat-b',
        discoveredModels: [],
        contextLength: '32768',
        apiKey: 'key-b',
        useForNewChats: true,
        discoverModels: true,
        status: 'connected',
      },
      {
        id: 'ep-a',
        name: 'Custom Bridge',
        providerId: 'prov-b',
        url: 'https://edited.example/v1',
        apiMode: 'chat-completions',
        defaultModel: DEFAULT_MODEL_ID,
        discoveredModels: [DEFAULT_MODEL_ID],
        contextLength: '32768',
        apiKey: 'key-edited',
        useForNewChats: true,
        discoverModels: true,
        status: 'untested',
      },
    ],
    { preferredEndpointId: 'ep-a' }
  );

  assert.equal(bridged.changed, true);
  assert.equal(bridged.endpoints.length, 1);
  assert.equal(bridged.endpoints[0].id, 'ep-a');
  assert.equal(bridged.endpoints[0].url, 'https://edited.example/v1');
  assert.equal(bridged.endpoints[0].apiMode, 'chat-completions');
  assert.equal(bridged.endpoints[0].defaultModel, DEFAULT_MODEL_ID);
  assert.deepEqual(bridged.removedIds, ['ep-b']);
});

test('live search utilities enforce SSRF safety, smart source routing, HTML cleanup, grounding rules, and text-tag fallback', async () => {
  const {
    detectSearchSources,
    extractHtmlTitle,
    extractSourcesFromToolCalls,
    formatSearchContextForPrompt,
    isPrivateIpAddress,
    isSafePublicHttpUrl,
    mergeUniqueSources,
    parseTextToolTags,
    sanitizeExternalHref,
    stripHtmlToReadableText,
    stripTextToolTags,
  } = await import('./liveSearchUtils');
  const { buildOpenAiToolsSchema } = await import('../services/toolsEngine');
  const { DEFAULT_TOOL_SETTINGS } = await import('./storage');

  // SSRF / URL safety checks
  assert.equal(isSafePublicHttpUrl('https://github.com/ggerganov/llama.cpp').ok, true);
  assert.equal(isSafePublicHttpUrl('http://localhost:3000/api/search').ok, false);
  assert.equal(isSafePublicHttpUrl('http://127.0.0.1:8080/').ok, false);
  assert.equal(isSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(isSafePublicHttpUrl('http://10.0.0.1/secret').ok, false);
  assert.equal(isSafePublicHttpUrl('http://192.168.1.10/router').ok, false);
  assert.equal(isSafePublicHttpUrl('http://172.16.0.5/internal').ok, false);
  assert.equal(isSafePublicHttpUrl('http://0x7f000001/').ok, false);
  assert.equal(isSafePublicHttpUrl('http://user:pass@example.com/').ok, false);
  assert.equal(isSafePublicHttpUrl('javascript:alert(1)').ok, false);
  assert.equal(isSafePublicHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(isSafePublicHttpUrl('http://printer.local/').ok, false);

  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
  assert.equal(isPrivateIpAddress('140.82.121.4'), false);

  // External link sanitization blocks XSS schemes
  assert.equal(sanitizeExternalHref('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHref('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalHref('https://huggingface.co/Qwen'), 'https://huggingface.co/Qwen');

  // Smart source routing
  const ghSources = detectSearchSources('best llama.cpp github repo for quantization');
  assert.equal(ghSources.includes('github'), true);
  const hfSources = detectSearchSources('latest qwen gguf models on hugging face');
  assert.equal(hfSources.includes('huggingface'), true);
  const wikiSources = detectSearchSources('history of the Byzantine Empire wikipedia');
  assert.equal(wikiSources.includes('wikipedia'), true);
  const redditSources = detectSearchSources('best local llm reddit discussion');
  assert.equal(redditSources.includes('reddit'), true);

  // HTML cleanup and title extraction
  const dirtyHtml = `
    <html>
      <head><title>Qwen4 &amp; Heretic Guide</title><script>evil()</script><style>body{}</style></head>
      <body>
        <nav>Menu Skip</nav>
        <main><h1>Hello World</h1><p>Clean &quot;readable&quot; text.</p></main>
        <footer>Copyright 2026</footer>
      </body>
    </html>
  `;
  assert.equal(extractHtmlTitle(dirtyHtml), 'Qwen4 & Heretic Guide');
  const cleanText = stripHtmlToReadableText(dirtyHtml, 200);
  assert.equal(cleanText.includes('evil()'), false);
  assert.equal(cleanText.includes('Menu Skip'), false);
  assert.equal(cleanText.includes('Copyright 2026'), false);
  assert.ok(cleanText.includes('Hello World'));
  assert.ok(cleanText.includes('Clean "readable" text.'));

  // Grounding prompt & dedupe
  const deduped = mergeUniqueSources([
    { title: 'llama.cpp', url: 'https://github.com/ggerganov/llama.cpp', snippet: 'LLM inference in C/C++', source: 'github' },
    { title: 'dup', url: 'https://github.com/ggerganov/llama.cpp/', snippet: 'Duplicate', source: 'github' },
    { title: 'bad', url: 'javascript:alert(1)', snippet: 'Blocked', source: 'web' },
  ]);
  assert.equal(deduped.length, 1);
  const grounded = formatSearchContextForPrompt(deduped, 'llama.cpp github');
  assert.ok(grounded.includes('https://github.com/ggerganov/llama.cpp'));
  assert.ok(grounded.includes('LIVE WEB RESULTS (verified):'));

  // Smart search-only-when-needed gate
  const { shouldRunLiveSearch } = await import('./liveSearchUtils');
  assert.deepEqual(shouldRunLiveSearch('hi'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('thanks!'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('explain that'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('fix this code'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('make it shorter'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('translate this to Hindi'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('what is 2 + 2'), { run: false, mode: 'none' });
  assert.deepEqual(shouldRunLiveSearch('Summarize https://github.com/ggml-org/llama.cpp'), {
    run: true,
    mode: 'read_url',
  });
  assert.deepEqual(shouldRunLiveSearch('find best llama.cpp repo on github'), {
    run: true,
    mode: 'github',
  });
  assert.deepEqual(shouldRunLiveSearch('latest news about qwen in 2026'), {
    run: true,
    mode: 'search',
  });

  // Compact context cap: max 4 results, ~300-char snippets, <= 2500 chars total
  const manySources = Array.from({ length: 8 }, (_, idx) => ({
    title: `Result ${idx + 1}`,
    url: `https://example.com/item-${idx + 1}`,
    snippet: 'A'.repeat(600),
    source: 'web' as const,
  }));
  const capped = formatSearchContextForPrompt(manySources, 'big query', [
    { url: 'https://example.com/page', title: 'Big Page', content: 'B'.repeat(5000) },
  ]);
  assert.ok(capped.length <= 2500);
  assert.ok(!capped.includes('https://example.com/item-5'));
  assert.ok(capped.includes('https://example.com/item-4'));

  // Text-tag fallback parsing & stripping
  const modelText =
    'Let me check.\n<search source="github">llama.cpp</search>\n<open_url>https://github.com/ggerganov/llama.cpp</open_url>\n<open_url>http://127.0.0.1/secret</open_url>';
  const tags = parseTextToolTags(modelText);
  assert.equal(tags.length, 2);
  assert.deepEqual(tags[0], { type: 'search', source: 'github', target: 'llama.cpp' });
  assert.deepEqual(tags[1], { type: 'browse', target: 'https://github.com/ggerganov/llama.cpp' });
  assert.equal(stripTextToolTags(modelText), 'Let me check.');

  // Recover verified Sources from persisted toolCalls records
  const recovered = extractSourcesFromToolCalls([
    {
      id: 't1',
      name: 'live_search',
      args: '{"query":"llama.cpp"}',
      status: 'done',
      result: JSON.stringify({ sources: deduped }),
    },
    {
      id: 't2',
      name: 'calculator',
      args: '{"expression":"2+2"}',
      status: 'done',
      result: '{"expression":"2+2","result":4}',
    },
  ]);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].url, 'https://github.com/ggerganov/llama.cpp');

  // Tool schema exposes zero-key multi-source search tools when Live Search is active
  const schema = buildOpenAiToolsSchema(DEFAULT_TOOL_SETTINGS, { liveSearchActive: true });
  const toolNames = schema.map((t) => t.function.name);
  assert.ok(toolNames.includes('search_github'));
  assert.ok(toolNames.includes('search_huggingface'));
  assert.ok(toolNames.includes('search_wikipedia'));
  assert.ok(toolNames.includes('search_reddit'));
  assert.ok(toolNames.includes('web_search'));
  assert.ok(toolNames.includes('read_webpage'));

  // Unified web-search intent routing
  const { detectWebSearchIntent } = await import('./liveSearchUtils');
  const urlIntent = detectWebSearchIntent('Summarize https://github.com/ggml-org/llama.cpp please');
  assert.equal(urlIntent.urlToRead, 'https://github.com/ggml-org/llama.cpp');
  assert.equal(urlIntent.statusLabel, 'Reading URL...');

  const ssrfIntent = detectWebSearchIntent('Read http://127.0.0.1:8080/internal');
  assert.equal(ssrfIntent.urlToRead, null);

  const ghIntent = detectWebSearchIntent('find best llama.cpp repos on github');
  assert.equal(ghIntent.wantsGithub, true);
  assert.equal(ghIntent.statusLabel, 'Searching GitHub...');

  const redditIntent = detectWebSearchIntent('what do reddit users think of qwen4');
  assert.equal(redditIntent.wantsRedditSite, true);
  assert.equal(redditIntent.searchQuery.startsWith('site:reddit.com '), true);
  assert.equal(redditIntent.statusLabel, 'Searching the web...');

  // DuckDuckGo Lite HTML parser extracts a.result-link and td.result-snippet cleanly
  const { parseDuckDuckGoLiteHtml, handleWebSearchAction } = await import(
    '../../netlify/functions/web-search'
  );
  const sampleDdgLiteHtml = `
    <table>
      <tr><td>1. <a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2Fggml-org%2Fllama.cpp" class='result-link'>ggml-org/llama.cpp</a></td></tr>
      <tr><td class='result-snippet'>LLM inference in C/C++ with &amp; GPU acceleration.</td></tr>
      <tr><td>2. <a href="https://en.wikipedia.org/wiki/Large_language_model" class="result-link">Large language model - Wikipedia</a></td></tr>
      <tr><td class="result-snippet">A large language model (LLM) is a language model trained on vast text.</td></tr>
    </table>
  `;
  const ddgParsed = parseDuckDuckGoLiteHtml(sampleDdgLiteHtml, 6);
  assert.equal(ddgParsed.length, 2);
  assert.equal(ddgParsed[0].url, 'https://github.com/ggml-org/llama.cpp');
  assert.equal(ddgParsed[0].title, 'ggml-org/llama.cpp');
  assert.ok(ddgParsed[0].snippet.includes('C/C++ with & GPU acceleration'));
  assert.equal(ddgParsed[1].url, 'https://en.wikipedia.org/wiki/Large_language_model');

  // Serverless handler rejects private SSRF URLs cleanly
  const ssrfRes = await handleWebSearchAction({
    action: 'read_url',
    url: 'http://127.0.0.1:8080/secret',
  });
  assert.equal(ssrfRes.status, 400);
  assert.equal(ssrfRes.body.ok, false);
});

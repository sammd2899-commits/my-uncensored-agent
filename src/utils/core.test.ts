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
  assert.equal(slugifyProviderId('Kaggle Qwen 27B'), 'kaggle-qwen-27b');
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
      { id: 'huihui-qwen3.8-27b' },
      { id: 'qwen2.5-coder-14b' },
      { id: 'huihui-qwen3.8-27b' },
    ],
  });
  assert.deepEqual(models, ['huihui-qwen3.8-27b', 'qwen2.5-coder-14b']);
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
    assert.equal(parsed.data.endpoints[0].providerId, 'kaggle-qwen-27b');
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

test('tokenUtils estimates tokens, parses 49K context window, caps max_tokens, and trims history safely', async () => {
  const {
    capOutputMaxTokens,
    estimateChatTokens,
    formatTokenCount,
    parseContextWindow,
    trimMessagesToContextBudget,
  } = await import('./tokenUtils');
  const { DEFAULT_AGENT_SETTINGS } = await import('./storage');

  assert.equal(DEFAULT_AGENT_SETTINGS.enableThinking, false);
  assert.equal(parseContextWindow('32768'), 32768);
  assert.equal(parseContextWindow('49152'), 49152);
  assert.equal(parseContextWindow('Auto'), 49152);
  assert.equal(parseContextWindow(''), 49152);
  assert.equal(formatTokenCount(4200), '4.2k');
  assert.equal(formatTokenCount(850), '850');

  // max_tokens never exceeds 4096 or full context window
  assert.equal(capOutputMaxTokens(49152, 49152), 4096);
  assert.equal(capOutputMaxTokens(2048, 49152), 2048);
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

  // web_search omitted cleanly when API key is not configured
  const schema = buildOpenAiToolsSchema(toolSettings);
  assert.deepEqual(
    schema.map((t) => t.function.name),
    ['calculator', 'get_current_datetime', 'read_webpage']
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
    modelId: 'qwen-27b',
    personaName: 'Coding Agent',
  });
  stats = recordUsageSample(stats, {
    tokensAdded: 200,
    tokensPerSecond: 60,
    modelId: 'qwen-27b',
    personaName: 'Coding Agent',
  });
  const summary = computeUsageSummary(stats);
  assert.equal(stats.totalMessages, 2);
  assert.equal(stats.totalTokens, 500);
  assert.equal(summary.avgTokensPerSecond, 50);
  assert.equal(summary.topModel, 'qwen-27b');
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

test('primary Kaggle Qwen 27B endpoint defaults and safeguard helper preserve user URLs and respect explicit deletion', async () => {
  const {
    PRIMARY_QWEN_PROVIDER_ID,
    createDefaultEndpoints,
    ensurePrimaryQwenEndpoint,
    isPrimaryQwenEndpoint,
  } = await import('./storage');

  const defaults = createDefaultEndpoints();
  assert.equal(defaults.length, 1);
  const qwen = defaults[0];
  assert.equal(qwen.name, 'Kaggle Qwen 27B');
  assert.equal(qwen.providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(qwen.url, '');
  assert.equal(qwen.apiMode, 'chat-completions');
  assert.equal(qwen.defaultModel, 'huihui-qwen3.8-27b');
  assert.equal(qwen.contextLength, '49152');
  assert.equal(qwen.apiKey, 'lm-studio');
  assert.equal(qwen.useForNewChats, true);
  assert.equal(qwen.discoverModels, true);
  assert.equal(isPrimaryQwenEndpoint(qwen), true);

  // Never overwrites an already-saved URL on kaggle-qwen-27b
  const withSavedUrl = [{ ...qwen, url: 'https://live-tunnel.ngrok-free.app/v1' }];
  const preserved = ensurePrimaryQwenEndpoint(withSavedUrl, false);
  assert.equal(preserved.length, 1);
  assert.equal(preserved[0].url, 'https://live-tunnel.ngrok-free.app/v1');

  // Auto-prepends primary endpoint when missing and user did not delete it (sets useForNewChats: false if another default exists)
  const imageOnly = [
    {
      id: 'ep-img',
      name: 'Qwen Image',
      providerId: 'qwen-image',
      url: 'https://img.ngrok-free.app/v1',
      apiMode: 'image-generation' as const,
      defaultModel: 'qwen-image-2.1-turbo',
      discoveredModels: [],
      contextLength: 'Auto',
      defaultImageSize: '1024x1024' as const,
      apiKey: 'lm-studio',
      useForNewChats: true,
      discoverModels: true,
      status: 'untested' as const,
    },
  ];
  const ensured = ensurePrimaryQwenEndpoint(imageOnly, false);
  assert.equal(ensured.length, 2);
  assert.equal(ensured[0].providerId, PRIMARY_QWEN_PROVIDER_ID);
  assert.equal(ensured[0].useForNewChats, false);

  // Respects double-confirmed deletion flag
  const afterConfirmedDelete = ensurePrimaryQwenEndpoint(imageOnly, true);
  assert.equal(afterConfirmedDelete.length, 1);
  assert.equal(afterConfirmedDelete[0].providerId, 'qwen-image');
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
  assert.ok(network.message.includes('VITE_SUPABASE_URL'));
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

test('27B self-learn memory engine distills facts, resolves contradictions, budgets context, and reconciles consolidation', async () => {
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

  // 2. Parsing structured JSON from 27B model (including <think> strip)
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

  // 4. 27B Context Budget Selection ranks relevant stack/projects + core rules within cap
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


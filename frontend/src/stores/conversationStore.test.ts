import { beforeEach, describe, expect, it } from 'vitest';
import { useConversationStore } from './conversationStore';

describe('conversationStore', () => {
  beforeEach(() => {
    useConversationStore.setState({ messages: [] });
  });

  it('adds a trimmed user message', () => {
    useConversationStore.getState().addUserMessage('  status report  ');
    const [message] = useConversationStore.getState().messages;
    expect(message?.role).toBe('user');
    expect(message?.text).toBe('status report');
    expect(message?.final).toBe(true);
  });

  it('streams an assistant message and finalizes it', () => {
    const id = useConversationStore.getState().beginAssistantMessage();
    useConversationStore.getState().appendToMessage(id, 'All ');
    useConversationStore.getState().appendToMessage(id, 'systems nominal.');
    let message = useConversationStore.getState().messages[0];
    expect(message?.text).toBe('All systems nominal.');
    expect(message?.streaming).toBe(true);

    useConversationStore.getState().finishMessage(id);
    message = useConversationStore.getState().messages[0];
    expect(message?.streaming).toBe(false);
    expect(message?.final).toBe(true);
  });

  it('replaces the same live transcript turn instead of duplicating it', () => {
    useConversationStore.getState().upsertTranscript('user', 'partial', false, 'turn-1');
    useConversationStore.getState().upsertTranscript('user', 'partial text', false, 'turn-1');
    const messages = useConversationStore.getState().messages;
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toBe('partial text');

    useConversationStore.getState().upsertTranscript('user', 'final text', true, 'turn-1');
    expect(useConversationStore.getState().messages[0]?.final).toBe(true);
    expect(useConversationStore.getState().messages[0]?.streaming).toBe(false);
  });

  it('finalizes every streaming message at once', () => {
    const first = useConversationStore.getState().beginAssistantMessage();
    const second = useConversationStore.getState().beginAssistantMessage();
    useConversationStore.getState().appendToMessage(first, 'a');
    useConversationStore.getState().appendToMessage(second, 'b');
    useConversationStore.getState().finalizeStreaming();
    for (const message of useConversationStore.getState().messages) {
      expect(message.final).toBe(true);
      expect(message.streaming).toBe(false);
    }
  });

  it('marks system messages and exports a readable log', () => {
    useConversationStore.getState().addUserMessage('hello');
    useConversationStore.getState().addSystemMessage('relink established');
    const exported = useConversationStore.getState().export();
    expect(exported).toContain('S.A.I.R.O. — DIALOGUE LOG');
    expect(exported).toContain('YOU: hello');
    expect(exported).toContain('SYSTEM: relink established');

    const system = useConversationStore.getState().messages.find((m) => m.role === 'system');
    expect(system?.final).toBe(true);
  });
});

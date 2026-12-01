import { beforeEach, describe, expect, it } from 'vitest';
import { useMemoryStore } from './memoryStore';

describe('memoryStore', () => {
  beforeEach(() => {
    useMemoryStore.setState({ entries: [] });
  });

  it('trims and stores a new entry', () => {
    const result = useMemoryStore.getState().add('  Operator works in Hinglish  ');
    expect(result.ok).toBe(true);
    expect(useMemoryStore.getState().entries[0]?.text).toBe('Operator works in Hinglish');
    expect(useMemoryStore.getState().texts()).toEqual(['Operator works in Hinglish']);
  });

  it('rejects empty and oversized entries', () => {
    expect(useMemoryStore.getState().add('   ').ok).toBe(false);
    expect(useMemoryStore.getState().add('x'.repeat(281)).ok).toBe(false);
    expect(useMemoryStore.getState().entries).toHaveLength(0);
  });

  it('rejects duplicates regardless of case', () => {
    useMemoryStore.getState().add('Call me Commander');
    const duplicate = useMemoryStore.getState().add('call me commander');
    expect(duplicate.ok).toBe(false);
    expect(useMemoryStore.getState().entries).toHaveLength(1);
  });

  it('caps the list at twelve entries', () => {
    for (let index = 0; index < 12; index += 1) {
      expect(useMemoryStore.getState().add(`memory ${index}`).ok).toBe(true);
    }
    const overflow = useMemoryStore.getState().add('one too many');
    expect(overflow.ok).toBe(false);
    expect(useMemoryStore.getState().entries).toHaveLength(12);
  });

  it('removes and clears entries', () => {
    useMemoryStore.getState().add('first');
    useMemoryStore.getState().add('second');
    const firstId = useMemoryStore.getState().entries[1]?.id;
    expect(firstId).toBeTruthy();
    useMemoryStore.getState().remove(firstId ?? '');
    expect(useMemoryStore.getState().entries.some((entry) => entry.id === firstId)).toBe(false);
    useMemoryStore.getState().clear();
    expect(useMemoryStore.getState().entries).toHaveLength(0);
  });
});

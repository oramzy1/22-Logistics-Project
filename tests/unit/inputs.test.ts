import { describe, expect, it } from 'vitest';
import { nextCode } from '../../Business-User/src/utils/codeInput';
import { amountDigits, groupThousands, placeName } from '../../Business-User/src/utils/amount';

describe('code boxes', () => {
  it.each([
    ['a pasted code', '', '123456', '123456'],
    ['a code with a space', '', '123 456', '123456'],
    ['a code inside a sentence', '', 'Your code is 123456.', '123456'],
    ['typing the next digit', '12', '123', '123'],
    ['deleting a digit', '123', '12', '12'],
    ['a new code pasted after old digits', '12', '12654321', '654321'],
    ['a new code pasted over a full one', '123456', '123456654321', '654321'],
    ['a seventh digit', '123456', '1234567', '123456'],
  ])('%s', (_name, before, text, after) => expect(nextCode(before, text)).toBe(after));
});

describe('amount field', () => {
  it.each([['', ''], ['999', '999'], ['10000', '10,000'], ['100000', '100,000'], ['1500000', '1,500,000']])(
    'groups "%s" as "%s"', (digits, shown) => expect(groupThousands(digits)).toBe(shown));
  it('keeps the same amount as commas move', () => {
    let digits = '';
    for (const key of '1234567') digits = amountDigits(groupThousands(digits) + key);
    expect(digits).toBe('1234567');
    expect(amountDigits('₦0,050')).toBe('50');
  });
  it.each([['', ''], ['5000', 'Thousands'], ['10000', 'Ten Thousands'], ['250000', 'Hundred Thousands'], ['1000000', 'Millions']])(
    'names %s as "%s"', (digits, name) => expect(placeName(digits)).toBe(name));
});

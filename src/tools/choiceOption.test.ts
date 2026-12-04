import {describe, expect, it} from 'vite-plus/test';

import {choiceOption} from './choiceOption';

describe('choiceOption', () => {
  const create = () => {
    const selected: string[] = [];
    const option = choiceOption<'basic' | 'scientific'>({
      id: 'view',
      label: 'View',
      choices: [
        {value: 'basic', label: 'Basic'},
        {value: 'scientific', label: 'Scientific'},
      ],
      value: () => 'basic',
      select: (value) => selected.push(value),
    });
    return {option, selected};
  };

  it('passes on a value among its choices', () => {
    const {option, selected} = create();

    option.select('scientific');

    expect(selected).toEqual(['scientific']);
  });

  it('ignores a value that is not one of its choices', () => {
    const {option, selected} = create();

    option.select('graphing');

    expect(selected).toEqual([]);
  });

  it('reads the current value from the tool', () => {
    expect(create().option.value()).toBe('basic');
  });
});

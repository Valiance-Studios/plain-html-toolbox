import type {ToolOption} from './types';

import {isOneOf} from '@lib/guards';

export interface ChoiceOptionSpec<T extends string> {
  readonly id: string;
  readonly label: string;
  readonly choices: readonly {readonly value: T; readonly label: string}[];
  value(): T;
  select(value: T): void;
}

/**
 * A tool option whose `select` passes on only the values among its choices, so the tool needn't check them.
 */
export function choiceOption<T extends string>(spec: ChoiceOptionSpec<T>): ToolOption {
  const values = spec.choices.map((choice) => choice.value);

  return {
    id: spec.id,
    label: spec.label,
    choices: spec.choices,
    value: () => spec.value(),
    select: (value) => {
      if (isOneOf(values, value)) {
        spec.select(value);
      }
    },
  };
}

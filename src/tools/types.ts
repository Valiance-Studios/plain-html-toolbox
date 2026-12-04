/**
 * The contract between the toolbox shell and its tools. A tool is plain HTML, CSS and TypeScript that the shell
 * loads on demand and mounts into an element it owns.
 */

export interface ToolOptionChoice {
  readonly value: string;
  readonly label: string;
}

/**
 * A setting the shell shows in its panel as a group of choices, such as the calculator's view.
 * The panel reads `value()` each time it opens, so a tool can also change the setting with its own keys.
 */
export interface ToolOption {
  readonly id: string;
  readonly label: string;
  readonly choices: readonly ToolOptionChoice[];
  value(): string;
  select(value: string): void;
}

export interface MountedTool {
  readonly options: readonly ToolOption[];

  /**
   * Removes the tool's listeners. The shell removes its markup.
   */
  destroy(): void;
}

export interface ToolModule {
  mount(host: HTMLElement): MountedTool;
}

export interface ToolDefinition {
  /**
   * The tool's URL path segment and its stored value, so it must stay stable once published.
   */
  readonly id: string;
  readonly name: string;

  /**
   * SVG markup. It uses `currentColor` so it follows the theme.
   */
  readonly icon: string;
  load(): Promise<ToolModule>;
}

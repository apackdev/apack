// The folder a panel's state is over, which every ask it makes names: an answer is of the folder it was asked about.

export interface OverFolder {
  readonly directory: string;
}

export const folderOf = ({ directory }: OverFolder) => ({ directory });
export const inFolder = <Input extends object>(input: Input, { directory }: OverFolder) => ({ ...input, directory });

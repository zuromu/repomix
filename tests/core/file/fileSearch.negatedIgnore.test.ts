import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getIgnorePatterns, searchFiles } from '../../../src/core/file/fileSearch.js';
import { logger } from '../../../src/shared/logger.js';
import { createTempDir } from '../../testing/tempDir.js';
import { createMockConfig, writeFixture } from '../../testing/testUtils.js';

// fast-glob does not support `!` re-inclusion in its ignore list and would exclude the
// negated file instead. Negated custom patterns are skipped with a warning until #400 is done.
// The warning is deduplicated per process, so each test uses its own distinct pattern.

describe('negated custom ignore patterns', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await createTempDir('repomix-negated-ignore-');
  });

  it('keeps the negated file packed instead of excluding it', async () => {
    await writeFixture(tmpDir, {
      'main.ts': 'export {};\n',
      'other.ts': 'export {};\n',
    });
    vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const { filePaths } = await searchFiles(tmpDir, createMockConfig({ ignore: { customPatterns: ['!main.ts'] } }));

    expect(filePaths).toEqual(['main.ts', 'other.ts']);
  });

  it('does not return negated patterns and warns once across multiple calls', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const config = createMockConfig({ ignore: { customPatterns: ['!once-only.ts'] } });

    const first = await getIgnorePatterns(tmpDir, config);
    await getIgnorePatterns(tmpDir, config);
    await getIgnorePatterns(tmpDir, config);

    expect(first).not.toContain('!once-only.ts');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"!once-only.ts"');
    expect(warn.mock.calls[0][0]).toContain('issues/400');
  });

  it('passes escaped literal "!" patterns and normal patterns through unchanged', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const config = createMockConfig({ ignore: { customPatterns: ['\\!foo', '*.log', '!escaped-check.ts'] } });

    const patterns = await getIgnorePatterns(tmpDir, config);

    expect(patterns).toContain('\\!foo');
    expect(patterns).toContain('*.log');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps extglob patterns such as !(*.ts) as ignore patterns', async () => {
    await writeFixture(tmpDir, {
      'a.ts': 'export {};\n',
      'b.md': '# b\n',
    });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const { filePaths } = await searchFiles(tmpDir, createMockConfig({ ignore: { customPatterns: ['!(*.ts)'] } }));

    expect(filePaths).toEqual(['a.ts']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('honours negations in .git/info/exclude and applies the rest at any depth', async () => {
    await writeFixture(tmpDir, {
      '.git/info/exclude': 'secret.txt\n!exclude-keep.txt\n',
      'secret.txt': 'x\n',
      'sub/secret.txt': 'x\n',
      'exclude-keep.txt': 'x\n',
      'sub/exclude-keep.txt': 'x\n',
    });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const { filePaths } = await searchFiles(tmpDir, createMockConfig());

    expect(filePaths).toEqual(['sub/exclude-keep.txt', 'exclude-keep.txt']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps re-included files from .git/info/exclude like .gitignore does', async () => {
    await writeFixture(tmpDir, {
      '.git/info/exclude': '*.log\n!important.log\n',
      'a.log': 'x\n',
      'important.log': 'x\n',
      'nested/a.log': 'x\n',
      'nested/important.log': 'x\n',
      'src/index.ts': 'export {};\n',
    });

    const { filePaths } = await searchFiles(tmpDir, createMockConfig({ ignore: { useDefaultPatterns: false } }));

    expect(filePaths.filter((filePath) => !filePath.startsWith('.git/')).sort()).toEqual([
      'important.log',
      'nested/important.log',
      'src/index.ts',
    ]);
  });

  it('does not re-include a file inside a directory excluded by .git/info/exclude', async () => {
    await writeFixture(tmpDir, {
      '.git/info/exclude': 'nested/\n!nested/keep.txt\n',
      'nested/keep.txt': 'x\n',
      'top.ts': 'export {};\n',
    });

    const { filePaths } = await searchFiles(tmpDir, createMockConfig());

    expect(filePaths).toEqual(['top.ts']);
  });
});

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectJava, javaVersionOf } from './projectTools';

const dirs: string[] = [];
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'rl-java-'));
  dirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('javaVersionOf', () => {
  it('lit la version dans un pom.xml ou un build.gradle', () => {
    expect(javaVersionOf('pom.xml', '<properties><java.version>21</java.version></properties>')).toBe('21');
    expect(javaVersionOf('pom.xml', '<maven.compiler.release>17</maven.compiler.release>')).toBe('17');
    expect(javaVersionOf('build.gradle.kts', 'java { toolchain { languageVersion.set(JavaLanguageVersion.of(21)) } }')).toBe('21');
    expect(javaVersionOf('build.gradle', "sourceCompatibility = '11'")).toBe('11');
    expect(javaVersionOf('pom.xml', '<project/>')).toBeNull();
  });
});

describe('detectJava', () => {
  it('trouve backend/pom.xml (cas FeuVert) et en tire la plage', () => {
    const root = project({ 'package.json': '{}', 'backend/pom.xml': '<java.version>21</java.version>' });
    expect(detectJava(root)).toEqual({ range: '>=21' });
  });

  it('Java requis même sans version lisible ; rien pour un projet Node pur ; ignore node_modules', () => {
    expect(detectJava(project({ 'pom.xml': '<project/>' }))).toEqual({});
    expect(detectJava(project({ 'package.json': '{}' }))).toBeNull();
    expect(detectJava(project({ 'node_modules/lib/pom.xml': '<java.version>8</java.version>' }))).toBeNull();
    expect(detectJava('/dossier/inexistant')).toBeNull();
  });
});

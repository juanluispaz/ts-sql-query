#!/usr/bin/env python3
"""Rewrite the relative imports into src/ of the TypeScript outside src/ to the aliases of the package.json `imports`.

Usage: python3 scripts/rewrite-test-imports.py <root> (--check | --apply)

<root> is the root of a tree of the repository (the working tree, or a commit extracted elsewhere). Every .ts file
outside src/ (test/, the templates of the doc code, any other file that imports src/; node_modules, dist and folders
whose name starts with a dot are skipped) is read, and each module specifier that is a relative path resolving into
src/ is rewritten:

    src/exports/v2/index.ts              -> #ts-sql-query
    src/exports/v2/<p>.ts                -> #ts-sql-query/<p>
    src/exports/v1/<p>.ts                -> #ts-sql-query/v1/<p>
    src/undistributed/testing/index.ts   -> #testing
    src/undistributed/testing/infra.ts   -> #testing/infra

The specifiers are those of `from '…'` (imports and re-exports), `import '…'`, `import('…')` and `declare module '…'`,
with either quote, also inside comments (the commented-out tests). A relative path to any other file of src/ is left
as it is and listed. The mapping is fixed here, not read from the tree, so it works on a tree of a commit made before
the aliases existed; an alias is never rewritten again, so the script is idempotent.

--check writes nothing and exits with 1 when a file would change; --apply writes the files. Both print the number of
files and specifiers, the count per alias, and the relative paths left.
"""
import collections
import os
import re
import sys

SPECIFIER = re.compile(
    r"""(?P<pre>\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\bdeclare\s+module\s+)(?P<q>['"])(?P<spec>\.{1,2}/[^'"\n]*)(?P=q)""")
SKIPPED_FOLDERS = {'node_modules', 'dist'}


def alias_of(module):
    """The alias of a module of src/ (its path under src/, without extension), or None."""
    if module == 'exports/v2/index':
        return '#ts-sql-query'
    if module.startswith('exports/v1/'):
        return '#ts-sql-query/v1/' + module[len('exports/v1/'):]
    if module.startswith('exports/v2/'):
        return '#ts-sql-query/' + module[len('exports/v2/'):]
    if module == 'undistributed/testing/index':
        return '#testing'
    if module == 'undistributed/testing/infra':
        return '#testing/infra'
    return None


def typescript_files(root, src):
    for folder, subfolders, files in os.walk(root):
        subfolders[:] = sorted(d for d in subfolders
                               if d not in SKIPPED_FOLDERS and not d.startswith('.') and os.path.join(folder, d) != src)
        for name in sorted(files):
            if name.endswith('.ts'):
                yield os.path.join(folder, name)


def main(argv):
    modes = [a for a in argv[1:] if a in ('--check', '--apply')]
    paths = [a for a in argv[1:] if not a.startswith('--')]
    if len(modes) != 1 or len(paths) != 1 or len(argv) != 3:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    apply = modes[0] == '--apply'
    root = os.path.realpath(paths[0])
    src = os.path.join(root, 'src')
    if not os.path.isdir(src):
        print(f'{root} has no src/ folder', file=sys.stderr)
        return 2

    per_alias = collections.Counter()
    left = collections.Counter()
    changed_files = 0
    for path in typescript_files(root, src):
        with open(path, encoding='utf8', newline='') as f:
            text = f.read()
        folder = os.path.dirname(path)

        def rewrite(m):
            target = os.path.normpath(os.path.join(folder, m['spec']))
            if not target.startswith(src + os.sep):
                return m[0]
            module = re.sub(r'\.(js|ts)$', '', target[len(src) + 1:]).replace(os.sep, '/')
            alias = alias_of(module)
            if alias is None:
                left[f'{os.path.relpath(path, root)} -> src/{module}'] += 1
                return m[0]
            per_alias[alias] += 1
            return m['pre'] + m['q'] + alias + m['q']

        new_text = SPECIFIER.sub(rewrite, text)
        if new_text != text:
            changed_files += 1
            if apply:
                with open(path, 'w', encoding='utf8', newline='') as f:
                    f.write(new_text)

    verb = 'rewritten' if apply else 'to rewrite'
    print(f'files {verb}: {changed_files} | specifiers {verb}: {sum(per_alias.values())}')
    for alias, count in sorted(per_alias.items(), key=lambda item: (-item[1], item[0])):
        print(f'{count:8} {alias}')
    print(f'relative paths into other files of src/, left as they are: {sum(left.values())}')
    for entry, count in sorted(left.items()):
        print(f'{count:8} {entry}')
    return 1 if changed_files and not apply else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))

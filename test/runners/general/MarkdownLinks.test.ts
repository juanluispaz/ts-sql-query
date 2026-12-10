// Every link of the .md files of the repository to one of its files, and to a section of one of its .md, reaches
// something. The pages of docs/ are not read: the strict build of the site checks them (`bun run docs:check`).

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { describe, expect, test } from '../../lib/testRunner.js'
import { ROOT } from '../lib/srcModules.js'

/** The lines of a Markdown text, the ones of its blocks of code and its inline code left out */
function proseLines(text: string): string[] {
    const result: string[] = []
    let fence: string | undefined
    for (const line of text.split('\n')) {
        // A block of code with backticks opens with no other backtick in its line, and closes with nothing else in it
        const mark = (fence === undefined ? /^\s*(`{3,}(?=[^`]*$)|~{3,})/ : /^\s*(`{3,}|~{3,})\s*$/).exec(line)?.[1]
        if (fence === undefined) {
            fence = mark
            result.push(mark === undefined ? line : '')
        } else {
            if (mark?.startsWith(fence)) {
                fence = undefined
            }
            result.push('')
        }
    }
    return result
}

/** The anchor GitHub gives to a heading, without the number of a repeated one */
function slugOf(heading: string): string {
    return heading
        .trim()
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
        .replace(/ /g, '-')
}

function anchorsOf(text: string): Set<string> {
    const result = new Set<string>()
    const repeated = new Map<string, number>()
    for (const line of proseLines(text)) {
        const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1]
        if (heading !== undefined) {
            const slug = slugOf(heading)
            const times = repeated.get(slug) ?? 0
            repeated.set(slug, times + 1)
            result.add(times === 0 ? slug : slug + '-' + times)
            // The pages of docs/ get their anchor from the site too, which joins the hyphens in a row
            result.add(slug.replace(/-+/g, '-'))
        }
        for (const id of line.matchAll(/(?:\bid|\bname)="([^"]+)"|\{\s*#([\w-]+)\s*\}/g)) {
            result.add((id[1] ?? id[2])!)
        }
    }
    return result
}

/** The targets of the links of a Markdown text, with their line */
function linksOf(text: string): { target: string; line: number }[] {
    // A link can continue in the next line, inside its text; a placeholder of inline code is not a link
    const prose = proseLines(text)
        .join('\n')
        .replace(/(`+)(?:(?!\n\n)[^`])*\1/g, (code) => code.replace(/[^\n]/g, 'x'))
    const result: { target: string; line: number }[] = []
    for (const match of prose.matchAll(/\]\(\s*<?([^()\s<>]+(?:\([^()\s]*\)[^()\s]*)*)>?(?:\s+"[^"]*")?\s*\)|^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm)) {
        result.push({ target: (match[1] ?? match[2])!, line: prose.slice(0, match.index).split('\n').length })
    }
    return result
}

/** What fails in the links of the text of a file, given by its path relative to the root of the repository */
function brokenLinks(file: string, text: string): string[] {
    const result: string[] = []
    for (const { target, line } of linksOf(text)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
            continue
        }
        const [path, anchor] = target.split('#') as [string, string | undefined]
        const to = path === '' ? join(ROOT, file) : normalize(join(ROOT, dirname(file), decodeURIComponent(path)))
        if (!existsSync(to)) {
            result.push(`${file}:${line}: ${target}: no such file`)
        } else if (anchor && to.endsWith('.md') && !anchorsOf(path === '' ? text : readFileSync(to, 'utf8')).has(decodeURIComponent(anchor))) {
            result.push(`${file}:${line}: ${target}: no such section`)
        }
    }
    return result
}

describe('MarkdownLinks', () => {
    test('every-link-between-the-md-files-reaches-something', () => {
        const git = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: ROOT, encoding: 'utf8' })
        expect(git.status).toBe(0)
        const files = git.stdout.split('\0').filter((file) => file !== '' && !file.startsWith('docs/') && existsSync(join(ROOT, file)))
        expect(files).toContain('CLAUDE.md')
        expect(files.flatMap((file) => brokenLinks(file, readFileSync(join(ROOT, file), 'utf8')))).toEqual([])
    })

    test('a-broken-link-is-found', () => {
        const text = [
            '# A `title`, of (two) parts',
            '## Same',
            '## Same',
            '[a](#a-title-of-two-parts) [b](#same-1) [c](CLAUDE.md#commands) [d](https://example.com/x#y) `[e](none.md)`',
            '```',
            '[f](none.md)',
            '```',
            '[g](none.md) [h](#same-2) [i](CLAUDE.md#none) [a text',
            'in two lines](none.md)',
            '[j]: none.md',
        ].join('\n')
        expect(brokenLinks('README.md', text)).toEqual([
            'README.md:8: none.md: no such file',
            'README.md:8: #same-2: no such section',
            'README.md:8: CLAUDE.md#none: no such section',
            'README.md:9: none.md: no such file',
            'README.md:10: none.md: no such file',
        ])
    })
})

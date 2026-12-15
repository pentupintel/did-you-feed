import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { keptNotePhoto, notePhotoPath, sitterLinkOpen, sitterNotePhotoPath, sitterPhotoPathAllowed } from './notePhoto'

describe('note photos', () => {
  it('stores a member note photo under the barn folder', () => {
    expect(notePhotoPath('0383f1ca-3395-4976-a243-20a755c471db', 'note-1')).toBe(
      '0383f1ca-3395-4976-a243-20a755c471db/note-1.jpg',
    )
    expect(sitterNotePhotoPath('ticket-1', 'note-1')).toBe('ticket-1/note-1.jpg')
  })

  it('keeps the phone copy when the upload does not succeed', () => {
    expect(
      keptNotePhoto({
        dataUrl: 'data:image/jpeg;base64,abc',
        photoPath: null,
        error: 'The photo could not be stored for the barn (upload refused). It is still on this phone.',
      }),
    ).toEqual({ dataUrl: 'data:image/jpeg;base64,abc', photoPath: null })
    expect(
      keptNotePhoto({ dataUrl: 'data:image/jpeg;base64,abc', photoPath: 'barn/note.jpg', error: null }),
    ).toEqual({ dataUrl: 'data:image/jpeg;base64,abc', photoPath: 'barn/note.jpg' })
  })

  it('refuses a sitter token that is revoked or expired', () => {
    const now = '2026-12-03T15:00:00.000Z'
    expect(sitterLinkOpen({ revokedAt: null, expiresAt: '2026-12-04T00:00:00.000Z' }, now)).toBe(true)
    expect(sitterLinkOpen({ revokedAt: '2026-12-03T12:00:00.000Z', expiresAt: '2026-12-04T00:00:00.000Z' }, now)).toBe(false)
    expect(sitterLinkOpen({ revokedAt: null, expiresAt: '2026-12-03T14:00:00.000Z' }, now)).toBe(false)
  })

  it('puts note photo checks in security-definer helpers, not in a direct table read', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261203100000_note_photos.sql', import.meta.url), 'utf8')
    expect(sql).toContain("values ('notes', 'notes', false, 5242880, null)")
    expect(sql).toContain('add column if not exists photo_path text')
    expect(sql).toContain('function public.note_photo_allowed(folder text)')
    expect(sql).toContain('function public.photo_ticket_valid(folder text)')
    expect(sql).toContain('function public.sitter_may_view_note_photo(p_token text, p_path text)')
    expect(sql).toContain('function public.sitter_note_photo_paths(p_token text)')
    expect(sql).toContain('security definer')
    expect(sql).toContain('set search_path = public')
    expect(sql).not.toContain('create_signed_url')
    expect(sql).not.toContain('alter table storage.objects enable row level security')
    expect(sql).toContain('public.photo_ticket_valid((storage.foldername(name))[1])')
    const policy = sql.slice(sql.indexOf('create policy notes_ticket_write'), sql.indexOf('drop function if exists public.sitter_note_photo_url'))
    expect(policy).not.toContain('photo_tickets')
    expect(sitterPhotoPathAllowed('barn-1', 'barn-1/note.jpg', null)).toBe(true)
    expect(sitterPhotoPathAllowed('barn-1', 'ticket/note.jpg', 'barn-1')).toBe(true)
    expect(sitterPhotoPathAllowed('barn-1', 'other-barn/note.jpg', null)).toBe(false)
    expect(sitterPhotoPathAllowed('barn-1', '../secret.jpg', 'barn-1')).toBe(false)
  })
})
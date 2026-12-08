/**
 * PearKit's debug-notes button wired to this app's notes object. Its corner dot says whether the Mac (the reader of
 * this device's notes) is on the notes space; stopping a note hands it to the sync bubble (DebugSyncBubble), which
 * follows the note to the Mac.
 *
 * It centres itself in the bar it sits in (PearKit's button starts at the top of its row, so it sat higher than the
 * buttons beside it). `expanded` shows the word beside the mic, as PearDrive does, where there is room for it: the
 * desktop's conversation header (Guy, 2026-11-30).
 */
import React from 'react';
import { debugNotes, onNoteSaveFailed } from '../debugNotes';
import { connectionLabel, connectionOf, noteSaved, useDebugSync } from '../debugSync';
import { DebugNotesButton, cn, useToast } from '../kit';

export function DebugButton({ className, expanded }: { className?: string; expanded?: boolean }) {
  const { sync } = useDebugSync();
  const { toast } = useToast();
  // a note that could not be saved says so (2026-12-04: an 8-minute note failed and nothing on screen said a word)
  React.useEffect(() => onNoteSaveFailed((description) => toast({ title: 'The debug note was not saved', description, tone: 'danger', duration: 20_000 })), [toast]);
  return (
    <DebugNotesButton
      notes={debugNotes()}
      variant={expanded ? 'expanded' : 'compact'}
      label="Debug"
      size="sm"
      className={cn('self-center', className)}
      connection={connectionOf(sync)}
      connectionLabel={connectionLabel(sync)}
      onStopped={(saved) => noteSaved(saved ? { id: saved.id, shared: saved.shared !== false && typeof saved.sharelink === 'string', recorded: saved.recorded, mac: (saved as { mac?: boolean }).mac === true } : null)}
    />
  );
}

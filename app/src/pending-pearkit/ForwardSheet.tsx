/**
 * Staged here until it moves into PearKit (as the look of its `ShareToSheet`): a file forwarded into another space,
 * picked from the same rows the app's own list of spaces is made of.
 *
 * Guy, memo 2027-01-01T21-04-00, on PearKit's ShareToSheet as it was: "this is just a straight list. They don't even
 * look selectable ... this should actually just be a list of my spaces with like the visual layout and the elements
 * and the styling that we use for everything ... right now this is just kind of like a random list of text." And its
 * name, "Share to", "implies that I'm going to be able to use it somewhere on my phone": that is the phone's own
 * share list (FilesView, "Save or send…", `sendOut.ts`), so this one is "Forward to a space".
 *
 * So: each space is the list's own row (its coloured mark, its name, a line under it), under the list's headings;
 * a space with one conversation has a ring at its right that fills when it is picked; one with several opens to its
 * conversations, each with its ring. What is closed to this device is dimmed, with the reason, and has no ring.
 *
 * It takes what `ShareToSheet` takes, and the rules are PearKit's own (`shareToLogic`): only the drawing is here.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, CountBadge, Icon, KeyboardSheet, SearchField, SidebarSection, Text, TextField, cn, shareToLogic, type SharePlace, type ShareTarget } from 'pearkit';
import { SidebarGroupRow, SidebarThreadItem } from './SidebarRows';

const { filesWords, groupPlaces, isTarget, openInside, opensOnPress, placeOpen, pressTarget, searchPlaces, targetWords } = shareToLogic;

export interface ForwardSheetProps {
  open: boolean;
  onClose: () => void;
  /** The names of what is forwarded. */
  files: readonly string[];
  /** Every space of the app, in the app's order, each with its heading (`group`) and its conversations inside. */
  places: readonly SharePlace[];
  /** Forward it; resolve when done (the window closes), throw to keep it open with the reason. */
  onForward: (target: ShareTarget, note: string) => Promise<void>;
  /** The heading over the spaces that have none of their own. Default "Spaces". */
  plainHeading?: string;
  testID?: string;
}

/** The ring at a row's right: empty means "this can be picked", filled means it is. */
function PickRing({ picked }: { picked: boolean }) {
  return (
    <View
      pointerEvents="none"
      className={cn('ml-1 mr-1.5 h-[22px] w-[22px] items-center justify-center rounded-full border-2', picked ? 'border-primary bg-primary' : 'border-overlay/30')}
    >
      {picked ? <Icon name="check-solid" size={13} tone="primary-foreground" /> : null}
    </View>
  );
}

export function ForwardSheet({ open, onClose, files, places, onForward, plainHeading = 'Spaces', testID = 'forward' }: ForwardSheetProps) {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<ShareTarget | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // a new window starts with nothing chosen
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setTarget(null);
    setOpened(null);
    setNote('');
    setBusy(false);
    setError('');
  }, [open]);

  const groups = useMemo(() => groupPlaces(searchPlaces(places, query)), [places, query]);
  const searching = query.trim() !== '';

  const press = (place: SharePlace) => {
    setError('');
    if (opensOnPress(place)) {
      setOpened((id) => (id === place.id && !searching ? null : place.id));
      return;
    }
    const picked = pressTarget(place);
    if (picked) setTarget((was) => (isTarget(was, picked.place, picked.inside) ? null : picked));
  };

  const forward = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      await onForward(target, note.trim());
      onClose();
    } catch (e) {
      setError((e as Error)?.message || 'It could not be forwarded.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardSheet open={open} onClose={onClose} title="Forward to a space" testID={testID} width={480}>
      <View style={{ gap: 12 }}>
        {files.length ? (
          <View className="flex-row items-center gap-2 px-1">
            <Icon name="document-solid" size={16} tone="icon" />
            <Text variant="body-sm" numberOfLines={1} className="min-w-0 flex-1">
              {filesWords(files)}
            </Text>
          </View>
        ) : null}
        {places.length > 6 ? <SearchField value={query} onChangeText={setQuery} placeholder="Find a space" testID={`${testID}-search`} /> : null}
        <View style={{ gap: 6 }}>
          {places.length === 0 ? (
            <Text variant="body-sm" tone="muted" className="px-1 py-4 text-center">
              There is no other space to forward to yet.
            </Text>
          ) : groups.length === 0 ? (
            <Text variant="body-sm" tone="muted" className="px-1 py-4 text-center">
              No space by that name.
            </Text>
          ) : null}
          {groups.map((g) => (
            <SidebarSection key={g.group} title={g.group || plainHeading} trailing={<CountBadge value={g.places.length} />}>
              {g.places.map((place) => {
                const many = opensOnPress(place);
                const shown = many && (searching || opened === place.id);
                const one = many ? null : pressTarget(place);
                const picked = !!one && isTarget(target, place, one.inside);
                const inside = place.places ?? [];
                const holdsPick = many && !shown && target?.place.id === place.id;
                return (
                  <View key={place.id} className="w-full" testID={`${testID}-place-${place.id}`}>
                    <SidebarGroupRow
                      seed={place.id}
                      title={place.name}
                      subtitle={place.closed ?? (holdsPick ? target?.inside?.name : many ? `${openInside(place).length} conversations` : place.detail)}
                      muted={!placeOpen(place)}
                      selected={picked || holdsPick}
                      open={shown}
                      onToggle={many ? () => press(place) : undefined}
                      onPress={placeOpen(place) ? () => press(place) : undefined}
                      trailing={one ? <PickRing picked={picked} /> : undefined}
                    />
                    {shown ? (
                      <View className="w-full gap-px">
                        {inside.map((c) => {
                          const chosen = isTarget(target, place, c);
                          const can = placeOpen(c);
                          return (
                            // the ring stands over the row's right end, in the middle of its height (the row's own
                            // `trailing` hangs from its top, for a small button)
                            <View key={c.id} className="relative w-full" testID={`${testID}-place-${place.id}-${c.id}`}>
                              <SidebarThreadItem
                                title={c.name}
                                snippet={c.closed ?? c.detail}
                                selected={chosen}
                                muted={!can}
                                onPress={
                                  can
                                    ? () => {
                                        setError('');
                                        setTarget(chosen ? null : { place, inside: c });
                                      }
                                    : undefined
                                }
                              />
                              {can ? (
                                <View pointerEvents="none" className="absolute bottom-0 right-1.5 top-0 justify-center">
                                  <PickRing picked={chosen} />
                                </View>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </SidebarSection>
          ))}
        </View>
        <TextField value={note} onChangeText={setNote} placeholder="Say something about it (optional)" testID={`${testID}-note`} />
        {error ? (
          <Text variant="caption" tone="danger" className="px-1" testID={`${testID}-error`}>
            {error}
          </Text>
        ) : null}
        <Button
          label={target ? `Forward to ${targetWords(target)}` : 'Choose a space'}
          variant="primary"
          size="lg"
          disabled={!target}
          loading={busy}
          onPress={() => void forward()}
          className="self-stretch"
          testID={`${testID}-done`}
        />
      </View>
    </KeyboardSheet>
  );
}

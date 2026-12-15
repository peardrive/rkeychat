/**
 * The one place the app imports PearKit from. While a component is still being added to PearKit
 * (feat/chat-shell) its stand-in lives under ./pending-pearkit with the same props and is exported from here,
 * so swapping it for the real one is a one-line change in this file.
 *
 * 2026-11-19: everything from rounds 1 and 2 (Chat, Menu, Toast, DropZone, Toggle, SegmentedControl, MarkdownText,
 * ActivityFeed, GlassBar, EmojiPicker, ProfileCard, SettingsBlock) is used from PearKit directly.
 * Dock, OrgTabs and the Home blocks came with cfe787f. 2026-12-01: the files page is PearKit's FileViews (the
 * stand-in file rows are gone) and the conversation's places are FolderTabs. Still stand-ins: the two-line sidebar
 * rows and the swipe row.
 */
export {
  AccessList,
  ActivityFeed,
  AppWindow,
  AskCard,
  AskFold,
  Attachments,
  Avatar,
  Button,
  CalloutBlock,
  Card,
  ChoiceCard,
  Chip,
  Composer,
  CountBadge,
  DangerZone,
  DebugNotesButton,
  dockSpace,
  Divider,
  DropZone,
  EmojiBar,
  EmojiPicker,
  EmptyState,
  FileViews,
  FolderTabs,
  GlassBar,
  GlassBarButton,
  HomeBlock,
  HomeGrid,
  Icon,
  IconButton,
  Kbd,
  LinkField,
  QRCode,
  ShareLinkCard,
  MarkdownText,
  MediaViewer,
  Menu,
  MenuButton,
  MessageList,
  MessageRow,
  OrgTabs,
  Pane,
  PaneBody,
  PaneHeader,
  PresenceRow,
  ProfileCard,
  SearchField,
  SectionLabel,
  SegmentedControl,
  SettingsBlock,
  SettingsRow,
  SetupStep,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  SidebarSection,
  SidebarSpacer,
  ResizeHandle,
  SidebarToggle,
  StatusDot,
  StatusPill,
  SyncBubble,
  Text,
  TextField,
  ThemeProvider,
  darkTheme,
  AgentMark,
  Thumbnail,
  ToastProvider,
  Toggle,
  Tooltip,
  UpdateNotice,
  UpdatesPanel,
  ViewSwitcher,
  WindowControls,
  cn,
  copyToClipboard,
  ALL_ORGS,
  DEFAULT_QUICK_EMOJI,
  fileKindFromName,
  formatBytes,
  messageTime,
  nextStepKey,
  placeOf,
  prevStepKey,
  applicableSteps,
  quotedMessages,
  syncBubbleLinger,
  syncProgressLabel,
  syncStateMeta,
  noticeFor,
  viewableAttachments,
  useSidebar,
  useTheme,
  useToast,
  withAlpha,
} from 'pearkit';
export type { AccessItem, ActivityItem, ActivityKind, AskAnswer, AskChoice, ChatAttachment, ChatMessage, ColorToken,  DroppedItem, IconName, IconSource, FileViewColors, FileViewItem, FileViewMode, FolderTab, MenuItem, NetworkState, OrgTabItem, PaneHeaderAction, PresencePerson, ProfileSection, StatusTone, SyncState, ToastOptions, UpdateChannelState, UpdateRelease, UpdateVersion, UpdatesStatus } from 'pearkit';

// Pending in PearKit: sidebar rows with two lines (a group head with avatar + subtitle; a thread with a snippet).
export { SidebarGroupRow, SidebarThreadItem } from './pending-pearkit/SidebarRows';

// Pending in PearKit: a list row that slides left to show its actions (a phone's Delete / Archive / More).
export { SwipeRow, swipeOffset, swipeRest } from './pending-pearkit/SwipeRow';
export type { SwipeAction } from './pending-pearkit/SwipeRow';
export { OptionsPad, OptionsMenu } from './pending-pearkit/OptionsPad';
export { DismissPad } from './pending-pearkit/DismissPad';

// Pending in PearKit: the two ways to start at the top of Home, new (left) and join with a key (right), as PearDrive.
export { StartTiles } from './pending-pearkit/StartTiles';
// 2026-12-07, the new-project steps: a device as a square, an agent or a person as a chip with one badge, steps that
// shrink as they are done, a window that rests on the keyboard
export { DeviceCarousel, DeviceGlyph, DeviceMark, DeviceTile, deviceKind } from './pending-pearkit/DeviceTile';
export type { DeviceChoice, DeviceKind, DeviceTileProps } from './pending-pearkit/DeviceTile';
export { AgentBadge, AgentChip, PersonChip } from './pending-pearkit/PeerChoice';
export type { AgentState } from './pending-pearkit/PeerChoice';
export { StepFlow } from './pending-pearkit/StepFlow';
// 2026-12-11: a key and what is signed under it as a tree (the account and its devices), and a meter in a few
// segments with one word (how well a new key was verified)
export { KeyTree } from './pending-pearkit/KeyTree';
export type { KeyTreeNode, KeyTreeProps } from './pending-pearkit/KeyTree';
export { StrengthMeter } from './pending-pearkit/StrengthMeter';
// a statement a person ticks (any number of several; ChoiceCard is one of a few)
export { CheckCard } from './pending-pearkit/CheckCard';
// a warning that stands before an act that changes who holds an account (CalloutBlock is an offer; this is not)
export { AlarmBlock } from './pending-pearkit/AlarmBlock';
// 2026-12-11: the Dialog that sits inside the screen (under the phone's top zone, above the keyboard, the title and
// the buttons pinned). vite.config.ts puts it in place of PearKit's own inside PearKit too; here it is exported from
// its file so its added props (step, actionsLayout, testID) are known to the app.
export { Dialog } from './pending-pearkit/Dialog';
export type { DialogProps } from './pending-pearkit/Dialog';
export { fitRoom, screenWords, showFieldIn, useScreenFit } from './pending-pearkit/screenFit';
export type { Room, ScreenEdges } from './pending-pearkit/screenFit';
// 2026-12-11, after the first walk through a process drawn on the dev page ("where those problems arose ought to be
// pearkit style modals and processes and thus fixing them once ought to fix them everywhere they are applied"):
// a process one step to a screen (StepsDialog), a key by its two ends (KeyText) and one key taking another's place
// (KeyChangeCard), a name typed as the yes (TypeToConfirm), instructions in order (NumberedLines), and a standing
// that can be tapped for what it means (StatusRow)
export { StepsDialog } from './pending-pearkit/StepsDialog';
export type { ProcessStep, StepsDialogProps } from './pending-pearkit/StepsDialog';
export { KeyText } from './pending-pearkit/KeyText';
export { KeyChangeCard } from './pending-pearkit/KeyChangeCard';
export type { KeyChangeCardProps } from './pending-pearkit/KeyChangeCard';
export { codePairs, keyEnds, keyShort } from './pending-pearkit/keyEnds';
export { TypeToConfirm } from './pending-pearkit/TypeToConfirm';
export { sameName, typedSoFar } from './pending-pearkit/confirmName';
export { NumberedLines } from './pending-pearkit/NumberedLines';
export type { NumberedLine } from './pending-pearkit/NumberedLines';
export { StatusRow } from './pending-pearkit/StatusRow';
// 2026-12-12: a standing notice inside a page, with at most one button (why nobody answers in a conversation, and
// the one thing to do about it; a project that was closed)
export { NoticeStrip } from './pending-pearkit/NoticeStrip';
export type { NoticeStripProps } from './pending-pearkit/NoticeStrip';
export { Dock, DockButton } from './pending-pearkit/Dock';
export { Glyph } from './pending-pearkit/DockGlyphs';
export { AddFilesSheet } from './pending-pearkit/AddFilesSheet';
export { ActivityFold } from './pending-pearkit/ActivityFold';
// 2026-12-11: addresses in a message. A bare address is a link (linkify, inside the staged MessageRow), and a space
// link (pearcore://…) is drawn as a block under its message when the app says what it is (LinkBlocks).
export { LinkBlock, LinkBlocks } from './pending-pearkit/LinkBlock';
export type { DescribeLink, LinkCard } from './pending-pearkit/LinkBlock';
export { findLinks, isSpaceLink, isWebLink, linkify, previewWords, spaceLinks } from './pending-pearkit/links';
// 2026-12-09: PearKit's emoji-reaction tool (its branch feat/emoji-reactions): the emoji-plus button and the pill it
// opens. The message row that uses them is ./pending-pearkit/MessageRow.tsx, put in place of PearKit's by
// vite.config.ts, so `MessageRow` and `MessageList` above already draw it.
export { ReactionAddButton, ReactionBox } from './pending-pearkit/EmojiReactions';
export type { ReactionAddButtonProps, ReactionBoxProps } from './pending-pearkit/EmojiReactions';
export type { ActivityFoldItem, ActivityFoldProps } from './pending-pearkit/ActivityFold';
export type { AddFilesSheetProps, AddItem } from './pending-pearkit/AddFilesSheet';
export type { GlyphName } from './pending-pearkit/DockGlyphs';
export type { DockButtonProps, DockItem, DockProps } from './pending-pearkit/Dock';
export type { FlowStep } from './pending-pearkit/StepFlow';
export { KeyboardSheet, useKeyboardInset } from './pending-pearkit/KeyboardSheet';
export type { StartTile, StartTilesProps } from './pending-pearkit/StartTiles';
// 2026-12-07: QRScanner is PearKit develop's own, staged until rKeyChat moves to develop; WebQRCamera is its camera
// for a page in a web view (the phone app), to go to PearKit beside it.
export { QRScanner } from './pending-pearkit/QRScanner';
export type { QRCameraPermission, QRCameraProps, QRScannerProps } from './pending-pearkit/QRScanner';
export { WebQRCamera, hasWebCamera, useWebQRCamera } from './pending-pearkit/WebQRCamera';
// 2026-12-15: names in a message (the mentions proposal): the row asks MentionTextContext for its words drawn with
// their names; MentionPill is one name in a line (pill, ink, mark, face).
export { MentionPill, MentionTextContext } from './pending-pearkit/MentionText';
export type { MentionLook, MentionPillProps, MentionRender } from './pending-pearkit/MentionText';

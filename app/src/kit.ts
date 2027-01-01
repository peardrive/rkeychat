/**
 * The one place the app imports PearKit from: the released package (`github:peardrive/pearkit#semver:^0.4.0`,
 * 2026-12-16), everything by name from 'pearkit' (and the update names from 'pearkit/updates', store/updates.ts).
 *
 * The pieces PearKit 0.4.0 does not have yet are the app's own, in ./pending-pearkit, exported from here below the
 * PearKit list. The staged copies of PearKit pieces that 0.4.0 now holds (AddStack, AddFanIcon, the emoji reactions,
 * Attachments, AgentMark, Icon, Dock, StepFlow, DeviceTile, PeerChoice, KeyboardSheet, QRScanner, GlassComposer) are
 * gone; the app uses PearKit's.
 */
export {
  AccessList,
  ActivityFeed,
  AddFanIcon,
  AddStack,
  AgentBadge,
  AgentChip,
  AgentMark,
  AppModal,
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
  DeviceCarousel,
  DeviceMark,
  DeviceTile,
  Dock,
  DockButton,
  dockSpace,
  Divider,
  DropZone,
  EmojiBar,
  EmojiPicker,
  EMOJI_CATEGORIES,
  REACTION_SET,
  EmptyState,
  FileViews,
  FolderTabs,
  GlassBar,
  GlassBarButton,
  HomeBlock,
  HomeGrid,
  Icon,
  IconButton,
  IconLook,
  InsideModal,
  Kbd,
  KeyboardSheet,
  LinkField,
  QRCode,
  QRScanner,
  ShareLinkCard,
  MarkdownText,
  MediaViewer,
  DocumentViewer,
  documentLogic,
  MessageActions,
  MessageFold,
  MessageList,
  OrgTabs,
  Pane,
  PaneBody,
  PaneHeader,
  PersonChip,
  PresenceRow,
  ProfileCard,
  SearchField,
  SelectionReply,
  searchEmoji,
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
  StepFlow,
  SyncBubble,
  Text,
  TextField,
  ThemeProvider,
  darkTheme,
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
  deviceKind,
  ALL_ORGS,
  DEFAULT_QUICK_EMOJI,
  fileKindFromName,
  formatBytes,
  isHeart,
  messageTime,
  nextStepKey,
  pillReactions,
  placeOf,
  prevStepKey,
  applicableSteps,
  quotedMessages,
  sendReaction,
  showReaction,
  standardAddItems,
  syncBubbleLinger,
  syncProgressLabel,
  syncStateMeta,
  themeToCssVariables,
  useKeyboardInset,
  viewableAttachments,
  useSidebar,
  useTheme,
  useToast,
  whenModalsSettled,
  withAlpha,
} from 'pearkit';
export type {
  AccessItem,
  ActivityItem,
  ActivityKind,
  AgentState,
  AskAnswer,
  AskChoice,
  ChatAttachment,
  ChatMessage,
  ColorToken,
  DeviceChoice,
  DeviceKind,
  DeviceTileProps,
  DockButtonProps,
  DockItem,
  DockProps,
  DroppedItem,
  FlowStep,
  IconName,
  IconSource,
  FileViewColors,
  FileViewItem,
  FileViewMode,
  FolderTab,
  MenuItem,
  NetworkState,
  OrgTabItem,
  PaneHeaderAction,
  PresencePerson,
  ProfileSection,
  QRCameraPermission,
  QRCameraProps,
  QRScannerProps,
  SharePlace,
  ShareTarget,
  StatusTone,
  SyncState,
  ToastOptions,
  UpdateRelease,
  UpdateVersion,
  UpdatesStatus,
} from 'pearkit';
// The update names (noticeFor, UpdateChannelState, ...) come only from 'pearkit/updates' in 0.4.0.
export { noticeFor } from 'pearkit/updates';
export type { UpdateChannelState } from 'pearkit/updates';

// ---- The app's own: pieces PearKit 0.4.0 does not have (each goes when PearKit takes it) ----------------------

// sidebar rows with two lines (a group head with avatar + subtitle; a thread with a snippet)
export { SidebarGroupRow, SidebarThreadItem } from './pending-pearkit/SidebarRows';
// a file forwarded into another space, picked from the list's own rows (Guy, memo 2027-01-01T21-04-00); PearKit's
// ShareToSheet is no longer used by the app
export { ForwardSheet } from './pending-pearkit/ForwardSheet';
// a list row that slides left to show its actions (a phone's Delete / Archive / More)
export { SwipeRow, swipeOffset, swipeRest } from './pending-pearkit/SwipeRow';
export type { SwipeAction } from './pending-pearkit/SwipeRow';
export { OptionsPad, OptionsMenu } from './pending-pearkit/OptionsPad';
// every menu of the app in the held message's look (Guy, 2026-12-25); they take what PearKit's Menu and MenuButton take
export { Menu, MenuButton } from './pending-pearkit/GlassMenu';
export { DismissPad } from './pending-pearkit/DismissPad';
// the two ways to start at the top of Home, new (left) and join with a key (right), as PearDrive
export { StartTiles } from './pending-pearkit/StartTiles';
export type { StartTile, StartTilesProps } from './pending-pearkit/StartTiles';
// 2026-12-11: a key and what is signed under it as a tree, and a meter in a few segments with one word
export { KeyTree } from './pending-pearkit/KeyTree';
export type { KeyTreeNode, KeyTreeProps } from './pending-pearkit/KeyTree';
export { StrengthMeter } from './pending-pearkit/StrengthMeter';
// a statement a person ticks (any number of several; ChoiceCard is one of a few)
export { CheckCard } from './pending-pearkit/CheckCard';
// a warning that stands before an act that changes who holds an account
export { AlarmBlock } from './pending-pearkit/AlarmBlock';
// 2026-12-11: the Dialog that sits inside the screen (under the phone's top zone, above the keyboard, the title and
// the buttons pinned), with `step`, `actionsLayout` and `testID`. PearKit 0.4.0's Dialog has none of these; this one
// goes through PearKit's AppModal like every other pop-up. PearKit's own pieces draw PearKit's Dialog.
export { Dialog } from './pending-pearkit/Dialog';
export type { DialogProps } from './pending-pearkit/Dialog';
export { fitRoom, screenWords, showFieldIn, useScreenFit } from './pending-pearkit/screenFit';
export type { Room, ScreenEdges } from './pending-pearkit/screenFit';
// 2026-12-11: a process one step to a screen, a key by its two ends, one key taking another's place, a name typed as
// the yes, instructions in order, and a standing that can be tapped for what it means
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
// 2026-12-12: a standing notice inside a page, with at most one button
export { NoticeStrip } from './pending-pearkit/NoticeStrip';
export type { NoticeStripProps } from './pending-pearkit/NoticeStrip';
// the dock's Chats glyph (chats-circle-solid), the one solid icon PearKit's registry lacks
export { Glyph } from './pending-pearkit/DockGlyphs';
export type { GlyphName } from './pending-pearkit/DockGlyphs';
// the add window for files dropped on a conversation (not the add button: that is PearKit's AddStack)
export { AddFilesSheet } from './pending-pearkit/AddFilesSheet';
export type { AddFilesSheetProps } from './pending-pearkit/AddFilesSheet';
// the permissions of one stretch of an agent's work, as one block
export { ActivityFold } from './pending-pearkit/ActivityFold';
export type { ActivityFoldItem, ActivityFoldProps } from './pending-pearkit/ActivityFold';
// 2026-12-11: addresses in a message. A bare address is a link (linkify), and a space link (pearcore://…) is drawn
// as a block under its message when the app says what it is (LinkBlocks).
export { LinkBlock, LinkBlocks } from './pending-pearkit/LinkBlock';
export type { DescribeLink, LinkCard } from './pending-pearkit/LinkBlock';
export { findLinks, isSpaceLink, isWebLink, linkify, previewWords, spaceLinks } from './pending-pearkit/links';
// the camera of a page in a web view (the phone app), for PearKit's QRScanner
export { WebQRCamera, hasWebCamera, useWebQRCamera } from './pending-pearkit/WebQRCamera';
// 2026-12-15: names in a message: the row asks MentionTextContext for its words drawn with their names
export { MentionPill, MentionTextContext } from './pending-pearkit/MentionText';
// the message list with one rule for where the conversation stands (Guy, 2026-12-24); PearKit's MessageList otherwise
export { FeedList } from './pending-pearkit/FeedList';
export type { FeedListProps } from './pending-pearkit/FeedList';
export { feedAtEnd, feedFromEnd, feedTop, settleFeed } from './pending-pearkit/feedPlace';
export type { MentionLook, MentionPillProps, MentionRender } from './pending-pearkit/MentionText';

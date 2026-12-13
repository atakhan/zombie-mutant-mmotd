export type BuildKind = "expansion" | "tower";

export type BuildMode = BuildKind | null;

export type SessionStatus = "created" | "running" | "stopped";

export type ClientRole = "player" | "spectator";

export type AppScreen = "shell" | "lobby" | "ops" | "ops_create" | "constructor" | "session";

export type ShellMode = "player" | "admin";

export type AccessMode = "public" | "private";

export type PlacementAlgo =
  | "symmetric"
  | "ring"
  | "clustered"
  | "spread"
  | "seeded_random";

export const WORLD_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192] as const;
export type WorldSize = (typeof WORLD_SIZES)[number];

export interface SessionSpecPayload {
  name: string;
  description: string;
  maxPlayers: number;
  access: AccessMode;
  joinCode: string;
  worldSize: WorldSize;
  outbreakCount: number;
  placement: PlacementAlgo;
  seed: number | null;
  startingGold: number;
  incomePerSec: number;
  startingWorkers: number;
  expansionCost: number;
  expansionRadius: number;
  enemiesPerAction: number;
  enemySpawnGapSec: number;
  cameraHeightMin: number;
  cameraHeightMax: number;
  cameraHeightStart: number;
  measureStepCm: number;
  workerObjectId: string;
  zombieObjectId: string;
  beaconObjectId: string;
  outbreakObjectId: string;
  towerObjectId: string;
}

export interface MeasureSnap {
  stepCm: number;
  humanHeightCm: number;
}

export interface ObjectSizeSnap {
  heightCm: number;
  widthCm?: number;
  radiusCm?: number;
  modelId?: string;
  objectId?: string;
}

export interface SessionObjectsSnap {
  human: ObjectSizeSnap;
  zombie: ObjectSizeSnap;
  beacon: ObjectSizeSnap;
  outbreak: ObjectSizeSnap;
}

export interface Point {
  x: number;
  y: number;
}

export interface TerritoryDisk {
  x: number;
  y: number;
  radius: number;
}

export interface PlayerSnap {
  id: string;
  slot: number;
  name: string;
  gold: number;
  workers: number;
  alive: boolean;
  beaconHp: number;
  territory: TerritoryDisk[];
}

export interface BuildingSnap {
  id: string;
  ownerId: string;
  kind: BuildKind;
  x: number;
  y: number;
}

export interface BuildSiteSnap {
  id: string;
  ownerId: string;
  kind: BuildKind;
  x: number;
  y: number;
  labor: number;
  laborRequired: number;
}

export interface WorkerSnap {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  activity: "idle" | "moving" | "working";
  queue: { kind: string; siteId?: string | null }[];
}

export interface TowerSnap {
  id: string;
  ownerId: string;
  x: number;
  y: number;
}

export interface EnemySnap {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

export interface BeaconSnap {
  slot: number;
  x: number;
  y: number;
  ownerId: string | null;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface RoadSnap {
  a: Point;
  b: Point;
}

export interface SessionSummary {
  id: string;
  name: string;
  description?: string;
  status: SessionStatus;
  players: number;
  maxPlayers: number;
  openSlots: number;
  spectators: number;
  access?: AccessMode;
  worldSize?: number;
  outbreakCount?: number;
  placement?: PlacementAlgo;
  templateId?: string | null;
  templateName?: string | null;
}

export interface SessionTemplateDto {
  id: string;
  name: string;
  spec: Partial<SessionSpecPayload> & { name?: string };
  updatedAt?: number;
}

export type SessionObjectSlot = "human" | "zombie" | "beacon" | "outbreak";

export type SessionObjectRigs = Partial<Record<SessionObjectSlot, unknown | null>>;

export interface SessionModelsMsg {
  type: "session_models";
  models: SessionObjectRigs;
}

export interface GameState {
  type: "state";
  tick: number;
  sessionId?: string;
  sessionName?: string;
  sessionStatus?: SessionStatus;
  map: { width: number; height: number };
  actionsTotal: number;
  enemiesPerAction: number;
  outbreak: Point;
  outbreaks?: Point[];
  roads: RoadSnap[];
  beacons: BeaconSnap[];
  players: PlayerSnap[];
  buildings: BuildingSnap[];
  buildSites?: BuildSiteSnap[];
  towers: TowerSnap[];
  workers?: WorkerSnap[];
  enemies: EnemySnap[];
  costs: { expansion: number; tower: number };
  camera?: { min: number; max: number; start: number };
  measure?: MeasureSnap;
  objects?: SessionObjectsSnap;
}

export interface WelcomeMsg {
  type: "welcome";
  playerId: string;
  slot: number;
  sessionId: string;
  role: ClientRole;
}

export interface SpectateOkMsg {
  type: "spectate_ok";
  sessionId: string;
  role: "spectator";
  playerId: null;
  slot: null;
}

export interface AdminOkMsg {
  type: "admin_ok";
}

export interface SessionsMsg {
  type: "sessions";
  sessions: SessionSummary[];
}

export interface SessionCreatedMsg {
  type: "session_created";
  session: SessionSummary;
}

export interface SessionUpdatedMsg {
  type: "session_updated";
  session: SessionSummary;
}

export interface LeftSessionMsg {
  type: "left_session";
}

export interface ErrorMsg {
  type: "error";
  message: string;
}

export interface SectionTemplateDto {
  id: string;
  section: string;
  name: string;
  values: Record<string, unknown>;
  updatedAt?: number;
}

export interface SectionTemplatesMsg {
  type: "section_templates";
  templates: Record<string, SectionTemplateDto[]>;
}

export interface SectionTemplateSavedMsg {
  type: "section_template_saved";
  template: SectionTemplateDto;
  templates: Record<string, SectionTemplateDto[]>;
}

export interface SectionTemplateDeletedMsg {
  type: "section_template_deleted";
  section: string;
  id: string;
  templates: Record<string, SectionTemplateDto[]>;
}

export interface SessionTemplatesMsg {
  type: "session_templates";
  templates: SessionTemplateDto[];
}

export interface SessionTemplateSavedMsg {
  type: "session_template_saved";
  template: SessionTemplateDto;
  templates: SessionTemplateDto[];
}

export interface SessionTemplateDeletedMsg {
  type: "session_template_deleted";
  id: string;
  templates: SessionTemplateDto[];
}

export interface ModelTemplateDto {
  id: string;
  name: string;
  kind: string;
  rig: Record<string, unknown>;
  updatedAt?: number;
}

export interface ModelTemplatesMsg {
  type: "model_templates";
  templates: ModelTemplateDto[];
}

export interface ModelTemplateSavedMsg {
  type: "model_template_saved";
  template: ModelTemplateDto;
  templates: ModelTemplateDto[];
}

export interface ModelTemplateDeletedMsg {
  type: "model_template_deleted";
  id: string;
  templates: ModelTemplateDto[];
}

export type GameObjectRole = "worker" | "zombie" | "beacon" | "outbreak" | "tower";

export interface GameObjectDto {
  id: string;
  name: string;
  role: GameObjectRole | string;
  modelId: string;
  heightCm: number;
  widthCm?: number;
  radiusCm?: number;
  bodyRadiusCm?: number;
  hp?: number;
  speed?: number;
  beaconDamage?: number;
  territoryRadius?: number;
  cost?: number;
  damage?: number;
  range?: number;
  fireIntervalSec?: number;
  updatedAt?: number;
}

export interface GameObjectsMsg {
  type: "game_objects";
  objects: GameObjectDto[];
}

export interface GameObjectSavedMsg {
  type: "game_object_saved";
  object: GameObjectDto;
  objects: GameObjectDto[];
}

export interface GameObjectDeletedMsg {
  type: "game_object_deleted";
  id: string;
  objects: GameObjectDto[];
}

export type ServerMessage =
  | GameState
  | WelcomeMsg
  | SpectateOkMsg
  | AdminOkMsg
  | SessionsMsg
  | SessionCreatedMsg
  | SessionUpdatedMsg
  | SessionDeletedMsg
  | SectionTemplatesMsg
  | SectionTemplateSavedMsg
  | SectionTemplateDeletedMsg
  | SessionTemplatesMsg
  | SessionTemplateSavedMsg
  | SessionTemplateDeletedMsg
  | ModelTemplatesMsg
  | ModelTemplateSavedMsg
  | ModelTemplateDeletedMsg
  | GameObjectsMsg
  | GameObjectSavedMsg
  | GameObjectDeletedMsg
  | SessionModelsMsg
  | LeftSessionMsg
  | ErrorMsg;

export interface ClientAuthAdmin {
  type: "auth_admin";
  password: string;
}

export interface ClientListSessions {
  type: "list_sessions";
}

export interface ClientCreateSession {
  type: "create_session";
  name?: string;
  templateId?: string;
  spec?: SessionSpecPayload | Partial<SessionSpecPayload>;
}

export interface ClientStartSession {
  type: "start_session";
  sessionId: string;
}

export interface ClientStopSession {
  type: "stop_session";
  sessionId: string;
}

export interface ClientDeleteSession {
  type: "delete_session";
  sessionId: string;
}

export interface SessionDeletedMsg {
  type: "session_deleted";
  sessionId: string;
}

export interface ClientJoin {
  type: "join";
  sessionId: string;
  name?: string;
  joinCode?: string;
}

export interface ClientSpectate {
  type: "spectate";
  sessionId: string;
}

export interface ClientLeaveSession {
  type: "leave_session";
}

export interface ClientBuild {
  type: "build";
  kind: BuildKind;
  x: number;
  y: number;
}

export interface ClientListSectionTemplates {
  type: "list_section_templates";
}

export interface ClientSaveSectionTemplate {
  type: "save_section_template";
  section: string;
  name: string;
  values: Record<string, unknown>;
  id?: string;
}

export interface ClientDeleteSectionTemplate {
  type: "delete_section_template";
  section: string;
  id: string;
}

export interface ClientListSessionTemplates {
  type: "list_session_templates";
}

export interface ClientSaveSessionTemplate {
  type: "save_session_template";
  name: string;
  spec: SessionSpecPayload;
  id?: string;
}

export interface ClientDeleteSessionTemplate {
  type: "delete_session_template";
  id: string;
}

export interface ClientListModelTemplates {
  type: "list_model_templates";
}

export interface ClientSaveModelTemplate {
  type: "save_model_template";
  name: string;
  rig: object;
  id?: string;
}

export interface ClientDeleteModelTemplate {
  type: "delete_model_template";
  id: string;
}

export interface ClientListGameObjects {
  type: "list_game_objects";
}

export interface ClientSaveGameObject {
  type: "save_game_object";
  object: Partial<GameObjectDto> & { name: string; role: string };
  id?: string;
}

export interface ClientDeleteGameObject {
  type: "delete_game_object";
  id: string;
}

export type ClientMessage =
  | ClientAuthAdmin
  | ClientListSessions
  | ClientCreateSession
  | ClientStartSession
  | ClientStopSession
  | ClientDeleteSession
  | ClientJoin
  | ClientSpectate
  | ClientLeaveSession
  | ClientBuild
  | ClientListSectionTemplates
  | ClientSaveSectionTemplate
  | ClientDeleteSectionTemplate
  | ClientListSessionTemplates
  | ClientSaveSessionTemplate
  | ClientDeleteSessionTemplate
  | ClientListModelTemplates
  | ClientSaveModelTemplate
  | ClientDeleteModelTemplate
  | ClientListGameObjects
  | ClientSaveGameObject
  | ClientDeleteGameObject;

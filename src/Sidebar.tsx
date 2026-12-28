import { Fragment, type Dispatch, type SetStateAction } from "react";
import {
  Folder as FolderIcon,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Trash2,
  CheckSquare,
  BookOpenText,
  ChartColumn,
  LibraryBig,
  LayoutDashboard,
} from "lucide-react";
import type { Course, Folder, Page, Workspace } from "./model";
import type { NavigationPreferences } from "./course-workspace";
import { verbs, type Verb } from "./routes";
import { CourseRail } from "./CourseRail";
import { dropTarget, type MenuItem, type useContextMenu } from "./organize";
import { peeks } from "./today";
import { openBoards } from "./board/door";
import type { backupStatus } from "./backup-reminder";

const verbIcons: Record<Verb["id"], typeof Home> = {
  study: Home,
  practice: CheckSquare,
  library: BookOpenText,
  progress: ChartColumn,
};

// The workspace sidebar: brand and collapse, search and capture, the four verbs,
// the course rail, set folders, and the trash, backup and settings links.
export function Sidebar({
  w, page, open, rail, enabled, navigation, setNavigation, courseId, inCourse, activeVerb,
  backup, folderMenu, folderItems, go, openPage, openVerb, openCourse, setCourseExpanded,
  openCourseTab, toggleCoursePin, renameCourse, deleteCourse, newFolder, openFolder, search, capture,
}: {
  w: Workspace;
  page: Page;
  open: boolean;
  rail: boolean;
  enabled: boolean;
  navigation: NavigationPreferences;
  setNavigation: Dispatch<SetStateAction<NavigationPreferences>>;
  courseId?: string;
  inCourse: boolean;
  activeVerb?: Verb;
  backup: ReturnType<typeof backupStatus>;
  folderMenu: ReturnType<typeof useContextMenu>;
  folderItems: (f: Folder) => MenuItem[];
  go: (p: Page) => void;
  openPage: (p: Page) => void;
  openVerb: (v: Verb) => void;
  openCourse: (id?: string) => void;
  setCourseExpanded: (id: string, open: boolean) => void;
  openCourseTab: (course: Course, tab: string) => void;
  toggleCoursePin: (course: Course) => void;
  renameCourse: (course: Course) => void;
  deleteCourse: (course: Course) => void;
  newFolder: () => void;
  openFolder: (id: string) => void;
  search: () => void;
  capture: () => void;
}) {
  return (
    <aside id="workspace-sidebar" className={"sidebar " + (open ? "open" : "")}>
      <div className="sidebar-head">
        <button className="brand" aria-label={rail ? "Lumen" : undefined} onClick={() => go("home")}>
          <img className="brand-mark brand-art" src="/icons/lumen-192.png" alt="" />
          <span className="rail-label">Lumen</span>
          <span className="brand-dot" aria-hidden="true">.</span>
        </button>
        <button
          className="quiet icon sidebar-collapse"
          aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
          aria-controls="workspace-sidebar"
          aria-expanded={!rail}
          onClick={() => setNavigation((n) => ({ ...n, collapsed: !rail }))}
        >
          {rail ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <div className="sidebar-actions">
        <button
          className="sidebar-search"
          aria-label={rail ? "Search or do…" : undefined}
          data-tip="Search or run a command"
          data-keys="⌘K"
          disabled={!enabled}
          onClick={search}
        >
          <Search size={15} aria-hidden="true" />
          <span className="rail-label">Search or do…</span>
          <kbd aria-hidden="true">⌘K</kbd>
        </button>
        <button
          className="sidebar-capture"
          aria-label="Quick capture"
          disabled={!enabled}
          onClick={capture}
        >
          <Plus size={17} />
        </button>
      </div>
      <nav className="sidebar-nav" aria-label="Workspace">
        {verbs.map((v) => {
          const Icon = verbIcons[v.id];
          const active = activeVerb?.id === v.id;
          return (
            <Fragment key={v.id}>
            <button
              data-warm-verb={v.id}
              className={active ? "nav-active" : ""}
              aria-current={active ? "page" : undefined}
              data-tip={rail ? v.label : undefined}
              onClick={() => openVerb(v)}
            >
              <Icon size={18} />
              <span className="rail-label">{v.label}</span>
            </button>
            {v === verbs[0] && <button data-tip={rail ? "Boards" : undefined} disabled={!enabled} onClick={() => openBoards()}>
              <LayoutDashboard size={18} />
              <span className="rail-label">Boards</span>
            </button>}
            </Fragment>
          );
        })}
        <button
          className={"rail-only" + (page === "courses" ? " nav-active" : "")}
          aria-current={page === "courses" ? "page" : undefined}
          data-tip="Courses"
          data-warm-page="courses"
          disabled={!enabled}
          onClick={() => openPage("courses")}
        >
          <LibraryBig size={18} />
          <span className="rail-label">Courses</span>
        </button>
      </nav>
      <CourseRail
        courses={w.courses}
        selected={courseId}
        activeTab={page === "courses" && courseId ? navigation.tabs[courseId] || "Overview" : undefined}
        guided={new Set((w.guides ?? []).map((g) => g.courseId).filter((id): id is string => !!id))}
        pins={navigation.pins}
        expanded={navigation.expanded ?? []}
        disabled={!enabled}
        listActive={page === "courses" && !inCourse}
        openList={() => openPage("courses")}
        open={(course) => openCourse(course.id)}
        toggle={(course) =>
          setCourseExpanded(course.id, !(navigation.expanded ?? []).includes(course.id))
        }
        openTab={(course, tab) => openCourseTab(course, tab)}
        readings={(course) => openCourseTab(course, "Readings")}
        todayReadings={(course) => openCourseTab(course, "Readings")}
        pin={toggleCoursePin}
        rename={renameCourse}
        remove={deleteCourse}
        peek={(course) => peeks(w).course(course)}
      />
      <div className="row between sidebar-folders">
        <span className="sidebar-caption">Folders</span>
        <button
          className="quiet icon"
          aria-label="Create folder"
          onClick={newFolder}
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="folder-list" role="region" aria-label="Folders" tabIndex={0}>
        {w.folders
          .filter((f) => !f.archived)
          .map((f) => (
            <div className="row folder-row" key={f.id} {...dropTarget("folder:" + f.id, "set")}>
              <button
                className="folder-link"
                onClick={() => openFolder(f.id)}
                {...folderMenu.keys(f.title, () => folderItems(f))}
              >
                <FolderIcon size={16} />
                {f.title}
              </button>
              {folderMenu.trigger(f.title, () => folderItems(f))}
            </div>
          ))}
      </div>
      <div className="sidebar-bottom">
        <button
          className={page === "trash" ? "nav-active" : ""}
          aria-label={rail ? "Recently deleted" : undefined}
          data-tip={rail ? "Recently deleted" : undefined}
          onClick={() => go("trash")}
          {...dropTarget("trash", "set note")}
        >
          <Trash2 size={18} />
          <span className="rail-label">Recently deleted</span>
          {!!w.trash?.length && <span className="nav-count">{w.trash.length}</span>}
        </button>
        <button
          className="sidebar-backup"
          data-warm-page="settings"
          aria-label={rail ? backup.label : undefined}
          data-tip={rail ? backup.label : undefined}
          data-stale={backup.stale || undefined}
          onClick={() => go("settings")}
        >
          <span className="status-dot" aria-hidden="true" />
          <span className="rail-label">{backup.label}</span>
        </button>
        <button
          className={page === "settings" ? "nav-active" : ""}
          data-warm-page="settings"
          aria-current={page === "settings" ? "page" : undefined}
          aria-label={rail ? "Settings & backup" : undefined}
          data-tip={rail ? "Settings & backup" : undefined}
          onClick={() => go("settings")}
        >
          <Settings size={18} />
          <span className="rail-label">Settings & backup</span>
        </button>
      </div>
    </aside>
  );
}

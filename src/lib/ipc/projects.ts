import { z } from "zod";
import {
  CreateProjectFromDraftInputSchema,
  CreateProjectInputSchema,
  ProjectDetailsSchema,
  ProjectRegistryEntrySchema,
  SaveProjectDraftInputSchema,
  type CreateProjectFromDraftInput,
  type CreateProjectInput,
  type ProjectDetails,
  type ProjectRegistryEntry,
  type SaveProjectDraftInput,
} from "../schemas/project";
import { IpcError, invokeValidated } from "./client";

const ProjectListResponseSchema = z.array(ProjectRegistryEntrySchema);
const NullableProjectDetailsSchema = ProjectDetailsSchema.nullable();
const VoidResponseSchema = z.null().or(z.undefined()).transform(() => undefined);

function parseRequest<T>(schema: z.ZodType<T>, input: T): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid project request input.",
      false,
    );
  }
  return parsed.data;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectDetails> {
  const validInput = parseRequest(CreateProjectInputSchema, input);
  return invokeValidated("create_project", { input: validInput }, ProjectDetailsSchema);
}

export async function createProjectFromRankingDraft(
  input: CreateProjectFromDraftInput,
): Promise<ProjectDetails> {
  const validInput = parseRequest(CreateProjectFromDraftInputSchema, input);
  return invokeValidated(
    "create_project_from_ranking_draft",
    { input: validInput },
    ProjectDetailsSchema,
  );
}

export async function listProjects(limit?: number): Promise<ProjectRegistryEntry[]> {
  return invokeValidated(
    "list_projects",
    limit !== undefined ? { limit } : {},
    ProjectListResponseSchema,
  );
}

export async function openProject(projectId: string): Promise<ProjectDetails> {
  const trimmed = projectId.trim();
  if (!trimmed) {
    throw new IpcError("VALIDATION_ERROR", "Project ID cannot be empty.", false);
  }
  return invokeValidated("open_project", { projectId: trimmed }, ProjectDetailsSchema);
}

export async function closeProject(): Promise<void> {
  return invokeValidated("close_project", undefined, VoidResponseSchema);
}

export async function getProjectDetails(projectId?: string): Promise<ProjectDetails | null> {
  return invokeValidated(
    "get_project_details",
    projectId !== undefined ? { projectId } : {},
    NullableProjectDetailsSchema,
  );
}

export async function saveProjectDraft(input: SaveProjectDraftInput): Promise<ProjectDetails> {
  const validInput = parseRequest(SaveProjectDraftInputSchema, input);
  return invokeValidated("save_project_draft", { input: validInput }, ProjectDetailsSchema);
}

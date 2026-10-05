import {
  supabase,
} from "../lib/supabase";

import type {
  DatabaseJob,
  JobsPageData,
  JobsStaff,
} from "../types/jobs";


type ProjectAssignment = {
  projectId: string;
  isActualSupervisor: boolean;
};


/* =========================================================
   CURRENT STAFF
========================================================= */

async function getCurrentStaff(
  username: string,
): Promise<JobsStaff> {
  const {
    data,
    error,
  } = await supabase
    .from("team_members")
    .select(`
      id,
      name,
      role
    `)
    .ilike(
      "username",
      username.trim(),
    )
    .eq(
      "status",
      "Active",
    )
    .single();


  if (
    error ||
    !data
  ) {
    console.error(
      "Staff lookup error:",
      error,
    );

    throw new Error(
      "Unable to load staff information.",
    );
  }


  if (
    data.role !== "Cleaner" &&
    data.role !== "Supervisor"
  ) {
    throw new Error(
      "This user does not have access to jobs.",
    );
  }


  return data as JobsStaff;
}


/* =========================================================
   ASSIGNED PROJECTS

   project_team is now the main source of truth.

   We ALSO read the old project_cleaners /
   project_coordinator_id assignments as a temporary fallback
   so older projects keep appearing until everything has been
   migrated by your senior developer.

   project_team always wins when both exist.
========================================================= */

async function getProjectAssignments(
  staff: JobsStaff,
): Promise<ProjectAssignment[]> {
  const assignmentMap =
    new Map<string, boolean>();


  /* -------------------------------------------------------
     NEW PROJECT_TEAM
  ------------------------------------------------------- */

  const {
    data: teamAssignments,
    error: teamAssignmentsError,
  } = await supabase
    .from("project_team")
    .select(`
      project_id,
      is_actual_supervisor,
      created_at
    `)
    .eq(
      "team_member_id",
      staff.id,
    )
    .order(
      "created_at",
      {
        ascending: true,
      },
    );


  if (teamAssignmentsError) {
    console.error(
      "Project team assignment error:",
      teamAssignmentsError,
    );

    throw new Error(
      "Unable to load project team assignments.",
    );
  }


  for (
    const assignment of
      teamAssignments ?? []
  ) {
    if (
      assignment.project_id
    ) {
      assignmentMap.set(
        assignment.project_id,
        Boolean(
          assignment.is_actual_supervisor,
        ),
      );
    }
  }


  /* -------------------------------------------------------
     LEGACY CLEANER FALLBACK

     IMPORTANT:
     We query this for every user, regardless of their
     team_members.role, because a normal Supervisor can now
     work as a Cleaner on a project.
  ------------------------------------------------------- */

  const {
    data: legacyCleanerAssignments,
    error: legacyCleanerError,
  } = await supabase
    .from("project_cleaners")
    .select("project_id")
    .eq(
      "cleaner_id",
      staff.id,
    );


  if (legacyCleanerError) {
    console.warn(
      "Legacy cleaner assignment lookup failed:",
      legacyCleanerError,
    );
  } else {
    for (
      const assignment of
        legacyCleanerAssignments ?? []
    ) {
      if (
        assignment.project_id &&
        !assignmentMap.has(
          assignment.project_id,
        )
      ) {
        assignmentMap.set(
          assignment.project_id,
          false,
        );
      }
    }
  }


  /* -------------------------------------------------------
     LEGACY SUPERVISOR FALLBACK

     IMPORTANT:
     We also query this for every user, regardless of their
     team_members.role, because a normal Cleaner can now act
     as Supervisor on a project.
  ------------------------------------------------------- */

  const {
    data: legacySupervisorAssignments,
    error: legacySupervisorError,
  } = await supabase
    .from("projects")
    .select("id")
    .eq(
      "project_coordinator_id",
      staff.id,
    );


  if (legacySupervisorError) {
    console.warn(
      "Legacy supervisor assignment lookup failed:",
      legacySupervisorError,
    );
  } else {
    for (
      const project of
        legacySupervisorAssignments ?? []
    ) {
      if (
        project.id &&
        !assignmentMap.has(
          project.id,
        )
      ) {
        assignmentMap.set(
          project.id,
          true,
        );
      }
    }
  }


  return Array.from(
    assignmentMap.entries(),
  ).map(
    (
      [
        projectId,
        isActualSupervisor,
      ],
    ) => ({
      projectId,
      isActualSupervisor,
    }),
  );
}


/* =========================================================
   JOBS
========================================================= */

export async function getJobsForUser(
  username: string,
  date?: string,
): Promise<JobsPageData> {
  const staff =
    await getCurrentStaff(
      username,
    );


  const assignments =
    await getProjectAssignments(
      staff,
    );


  if (
    assignments.length === 0
  ) {
    return {
      staff,
      jobs: [],
    };
  }


  const projectIds =
    assignments.map(
      (assignment) =>
        assignment.projectId,
    );


  const assignmentByProject =
    new Map(
      assignments.map(
        (assignment) => [
          assignment.projectId,
          assignment,
        ],
      ),
    );


  /* =======================================================
     PROJECT DETAILS
  ======================================================= */

  const {
    data: projects,
    error: projectsError,
  } = await supabase
    .from("projects")
    .select(`
      id,
      code,
      name,
      project_title,
      project_type,
      address,
      location,
      status
    `)
    .in(
      "id",
      projectIds,
    );


  if (projectsError) {
    console.error(
      "Projects error:",
      projectsError,
    );

    throw new Error(
      "Unable to load projects.",
    );
  }


  /* =======================================================
     PROJECT OCCURRENCES
  ======================================================= */

  let occurrenceQuery = supabase
    .from(
      "project_occurrences",
    )
    .select(`
      id,
      project_id,
      occurrence_date,
      start_time,
      end_time
    `)
    .in(
      "project_id",
      projectIds,
    );

  if (date) {
    occurrenceQuery = occurrenceQuery.eq(
      "occurrence_date",
      date,
    );
  }

  const {
    data: occurrences,
    error: occurrencesError,
  } = await occurrenceQuery
    .order(
      "occurrence_date",
      {
        ascending: true,
      },
    )
    .order(
      "start_time",
      {
        ascending: true,
      },
    );


  if (occurrencesError) {
    console.error(
      "Occurrences error:",
      occurrencesError,
    );

    throw new Error(
      "Unable to load job schedules.",
    );
  }


  /* =======================================================
     JOB REVIEWS / STATUS

     We load all reviews for assigned projects, then select
     only the current user's correct review according to
     their role on THAT PROJECT.
  ======================================================= */

  const {
    data: reviews,
    error: reviewsError,
  } = await supabase
    .from("job_reviews")
    .select(`
      id,
      occurrence_id,
      project_id,
      cleaner_id,
      project_coordinator_id,
      scheduled_date,
      sign_in_time,
      sign_out_time,
      status
    `)
    .in(
      "project_id",
      projectIds,
    );


  if (reviewsError) {
    console.warn(
      "Reviews error:",
      reviewsError,
    );
  }


  /* =======================================================
     MERGE DATA
  ======================================================= */

  const jobs: DatabaseJob[] =
    (
      occurrences ?? []
    ).map(
      (occurrence) => {
        const project =
          projects?.find(
            (item) =>
              item.id ===
              occurrence.project_id,
          );


        const assignment =
          assignmentByProject.get(
            occurrence.project_id,
          );


        const isProjectSupervisor =
          Boolean(
            assignment
              ?.isActualSupervisor,
          );


        /*
          IMPORTANT:

          Status is based on THIS user's review for THIS
          occurrence, not another cleaner's review.
        */

        const matchingReviews =
          (
            reviews ?? []
          ).filter(
            (review) => {
              if (
                review.project_id !==
                occurrence.project_id
              ) {
                return false;
              }


              const sameOccurrence =
                review.occurrence_id
                  ? review.occurrence_id ===
                    occurrence.id
                  : review.scheduled_date ===
                    occurrence.occurrence_date;


              if (
                !sameOccurrence
              ) {
                return false;
              }


              if (
                isProjectSupervisor
              ) {
                return (
                  review.project_coordinator_id ===
                    staff.id &&
                  review.cleaner_id ===
                    null
                );
              }


              return (
                review.cleaner_id ===
                staff.id
              );
            },
          );


        let status:
          DatabaseJob["status"] =
          "Scheduled";


        const active =
          matchingReviews.some(
            (review) =>
              Boolean(
                review.sign_in_time,
              ) &&
              !review.sign_out_time,
          );


        const completed =
          matchingReviews.some(
            (review) =>
              review.status ===
              "Complete" &&
              Boolean(
                review.sign_out_time,
              ),
          );


        const incomplete =
          matchingReviews.some(
            (review) =>
              review.status ===
                "Incomplete" &&
              Boolean(
                review.sign_out_time,
              ),
          );


        if (completed) {
          status =
            "Completed";
        } else if (active) {
          status =
            "In Progress";
        } else if (incomplete) {
          status =
            "Incomplete";
        }


        const matchedReview =
          matchingReviews.find(
            (review) =>
              review.status ===
                "Complete" &&
              Boolean(
                review.sign_out_time,
              ),
          ) ??
          matchingReviews.find(
            (review) =>
              review.status ===
                "Incomplete" &&
              Boolean(
                review.sign_out_time,
              ),
          ) ??
          matchingReviews.find(
            (review) =>
              Boolean(
                review.sign_in_time,
              ) &&
              !review.sign_out_time,
          ) ??
          matchingReviews[0] ??
          null;


        return {
          reviewId:
            matchedReview?.id ??
            null,

          occurrenceId:
            occurrence.id,

          projectId:
            occurrence.project_id,

          code:
            project?.code ??
            "JOB",

          type:
            project?.project_type ??
            "Cleaning",

          title:
            project?.project_title ??
            project?.name ??
            "Cleaning Job",

          date:
            occurrence.occurrence_date,

          startTime:
            occurrence.start_time,

          endTime:
            occurrence.end_time,

          address:
            project?.address ??
            project?.location ??
            "Address unavailable",

          status,

          projectRole:
            isProjectSupervisor
              ? "Supervisor"
              : "Cleaner",

          isProjectSupervisor,
        };
      },
    );


  return {
    staff,
    jobs,
  };
}

export async function getJobsForDate(
  username: string,
  date: string,
): Promise<JobsPageData> {
  return getJobsForUser(
    username,
    date,
  );
}

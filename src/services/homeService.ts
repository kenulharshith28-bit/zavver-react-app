import {
  supabase,
} from "../lib/supabase";

import type {
  HomeData,
  HomeJob,
  HomeStaff,
} from "../types/home";


type ProjectAssignment = {
  projectId: string;
  isActualSupervisor: boolean;
};


/* =========================================================
   LOCAL DATE
========================================================= */

function getLocalDateString() {
  const date = new Date();

  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1,
    ).padStart(
      2,
      "0",
    );

  const day =
    String(
      date.getDate(),
    ).padStart(
      2,
      "0",
    );

  return `${year}-${month}-${day}`;
}


/* =========================================================
   CURRENT STAFF
========================================================= */

export async function getStaffByUsername(
  username: string,
): Promise<HomeStaff> {
  const {
    data,
    error,
  } = await supabase
    .from("team_members")
    .select(`
      id,
      code,
      name,
      role,
      username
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
      "Unable to find the current staff member.",
    );
  }


  if (
    data.role !== "Cleaner" &&
    data.role !== "Supervisor"
  ) {
    throw new Error(
      "This user does not have mobile app access.",
    );
  }


  return data as HomeStaff;
}


/* =========================================================
   PROJECT ASSIGNMENTS

   NEW SOURCE OF TRUTH:
   project_team

   IMPORTANT:
   We also read the old assignment fields as a temporary
   fallback so older projects do not disappear before your
   senior developer migrates every project to project_team.

   project_team ALWAYS wins when a project exists in both.
========================================================= */

async function getProjectAssignments(
  staff: HomeStaff,
): Promise<ProjectAssignment[]> {
  const assignmentMap =
    new Map<string, boolean>();


  /* -------------------------------------------------------
     NEW PROJECT_TEAM ASSIGNMENTS
  ------------------------------------------------------- */

  const {
    data: teamAssignments,
    error: teamAssignmentError,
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


  if (teamAssignmentError) {
    console.error(
      "Project team assignment error:",
      teamAssignmentError,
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
      /*
        If duplicate rows somehow exist,
        the newest row wins because the
        query is ordered oldest -> newest.
      */

      assignmentMap.set(
        assignment.project_id,
        Boolean(
          assignment.is_actual_supervisor,
        ),
      );
    }
  }


  /* -------------------------------------------------------
     LEGACY CLEANER ASSIGNMENTS

     Used only when that project has no project_team row.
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
     LEGACY SUPERVISOR ASSIGNMENTS

     Used only when that project has no project_team row.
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
   HOME DATA
========================================================= */

export async function getHomeData(
  username: string,
): Promise<HomeData> {
  const staff =
    await getStaffByUsername(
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
      todayJobs: [],
      upcomingJobs: [],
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
    error: projectError,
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


  if (projectError) {
    console.error(
      "Project details error:",
      projectError,
    );

    throw new Error(
      "Unable to load project details.",
    );
  }


  /* =======================================================
     PROJECT OCCURRENCES
  ======================================================= */

  const today =
    getLocalDateString();


  const {
    data: occurrences,
    error: occurrenceError,
  } = await supabase
    .from("project_occurrences")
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
    )
    .gte(
      "occurrence_date",
      today,
    )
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


  if (occurrenceError) {
    console.error(
      "Occurrence error:",
      occurrenceError,
    );

    throw new Error(
      "Unable to load job schedule.",
    );
  }


  /* =======================================================
     JOB REVIEWS

     We load reviews for the assigned projects, then choose
     the correct review for each project using that project's
     project_team role.

     Supervisor review:
       project_coordinator_id = staff.id
       cleaner_id IS NULL

     Cleaner/team-member review:
       cleaner_id = staff.id
  ======================================================= */

  const {
    data: reviews,
    error: reviewError,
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
    )
    .gte(
      "scheduled_date",
      today,
    );


  if (reviewError) {
    console.warn(
      "Unable to load job status:",
      reviewError,
    );
  }


  /* =======================================================
     MERGE PROJECT + OCCURRENCE + REVIEW
  ======================================================= */

  const jobs: HomeJob[] =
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


              /*
                Prefer exact occurrence_id.

                scheduled_date is kept only as
                compatibility for older reviews.
              */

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
          HomeJob["status"] =
          "pending";


        const completed =
          matchingReviews.some(
            (review) =>
              review.status ===
                "Complete" ||
              review.status ===
                "Completed",
          );


        const active =
          matchingReviews.some(
            (review) =>
              Boolean(
                review.sign_in_time,
              ) &&
              !review.sign_out_time,
          );


        if (completed) {
          status =
            "completed";
        } else if (active) {
          status =
            "active";
        }

        const matchedReview =
          matchingReviews.find(
            (review) =>
              review.status ===
                "Complete" ||
              review.status ===
                "Completed",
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

          projectName:
            project?.project_title ??
            project?.name ??
            "Cleaning Project",

          title:
            project?.project_title ??
            project?.name ??
            "Cleaning Job",

          projectType:
            project?.project_type ??
            "Cleaning",

          address:
            project?.address ??
            project?.location ??
            "Address not available",

          date:
            occurrence.occurrence_date,

          startTime:
            occurrence.start_time,

          endTime:
            occurrence.end_time,

          status,

          projectRole:
            isProjectSupervisor
              ? "Supervisor"
              : "Cleaner",

          isProjectSupervisor,
        };
      },
    );


  const todayJobs =
    jobs.filter(
      (job) =>
        job.date ===
        today,
    );


  const upcomingJobs =
    jobs.filter(
      (job) =>
        job.date >
        today,
    );


  return {
    staff,
    todayJobs,
    upcomingJobs,
  };
}

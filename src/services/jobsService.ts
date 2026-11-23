import type { DatabaseJob, JobsPageData } from "../types/jobs";
import { getAssignedSchedule } from "./mobileScheduleService";

export async function getJobsForUser(token: string): Promise<JobsPageData> {
  const { staff, jobs } = await getAssignedSchedule(token);

  const assignedJobs = jobs
    .filter((job) => !job.completedReviewId)
    .map((job): DatabaseJob => ({
      reviewId: job.incompleteReviewId ?? job.activeReviewId ?? job.anyReviewId,
      occurrenceId: job.occurrenceId,
      projectId: job.projectId,
      code: job.code ?? "JOB",
      type: job.type ?? "Cleaning",
      title: job.title ?? job.name ?? "Cleaning Job",
      date: job.date,
      startTime: job.startTime,
      endTime: job.endTime,
      isAnyTime: job.isAnyTime === true,
      address: job.address ?? job.location ?? "Address unavailable",
      status: job.activeReviewId ? "In Progress" : job.incompleteReviewId ? "Incomplete" : "Scheduled",
      projectRole: job.isProjectSupervisor ? "Supervisor" : "Cleaner",
      isProjectSupervisor: job.isProjectSupervisor,
    }));

  return {
    staff: { id: staff.id, name: staff.name, role: staff.role },
    jobs: assignedJobs,
  };
}

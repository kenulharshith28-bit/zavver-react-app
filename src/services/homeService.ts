import type { HomeData, HomeJob } from "../types/home";
import { getAssignedSchedule } from "./mobileScheduleService";

function getLocalDateString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function getHomeData(token: string): Promise<HomeData> {
  const today = getLocalDateString();
  const { staff, jobs } = await getAssignedSchedule(token, today);

  const homeJobs = jobs.map((job): HomeJob => ({
    reviewId: job.completedReviewId ?? job.activeReviewId ?? job.anyReviewId,
    occurrenceId: job.occurrenceId,
    projectId: job.projectId,
    code: job.code ?? "JOB",
    projectName: job.title ?? job.name ?? "Cleaning Project",
    title: job.title ?? job.name ?? "Cleaning Job",
    projectType: job.type ?? "Cleaning",
    address: job.address ?? job.location ?? "Address not available",
    date: job.date,
    startTime: job.startTime,
    endTime: job.endTime,
    isAnyTime: job.isAnyTime === true,
    status: job.completedReviewId ? "completed" : job.activeReviewId ? "active" : "pending",
    projectRole: job.isProjectSupervisor ? "Supervisor" : "Cleaner",
    isProjectSupervisor: job.isProjectSupervisor,
  }));

  // Completed jobs belong in History, not on Home.
  // Keep the underlying project/occurrence/review records unchanged.
  const visibleHomeJobs = homeJobs.filter(
    (job) => job.status !== "completed",
  );

  return {
    staff,
    todayJobs: visibleHomeJobs.filter((job) => job.date === today),
    upcomingJobs: visibleHomeJobs.filter((job) => job.date > today),
  };
}

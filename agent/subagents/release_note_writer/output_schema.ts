import { z } from "zod";

export const ReleaseNoteDraftSchema = z.object({
    drafts: z.array(
        z.object({
            unitId: z.string(),

            title: z.string(),

            body: z.string(),

            evidenceRecordIds: z.array(z.string()),
        })
    ),

    warnings: z.array(z.string()),
});

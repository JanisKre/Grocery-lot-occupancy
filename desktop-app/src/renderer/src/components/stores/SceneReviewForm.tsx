import { sceneHint, type SceneOpinion } from "@shared/scene-quality";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  capturePrecision,
  reviewIsEmpty,
  SCENE_EXCLUSION_REASONS,
  type SceneReview,
  type SeriesScene,
} from "@shared/image-series";
import type { ExclusionReason } from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { SelectField } from "@renderer/components/common/SelectField";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { captureDate } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";

const USED = "used";
type Use = typeof USED | (typeof SCENE_EXCLUSION_REASONS)[number];

/**
 * The user's review of one image: leave it out of the figures with a
 * reason, or count the vehicles by hand. A hand count never replaces the
 * detector's; it measures its error. Whether an image the app leaves out is
 * used is no question: the reason stands there instead.
 */
export function SceneReviewForm({
  watchlistId,
  storeId,
  scene,
  excluded,
  asksPresence = false,
  onSaved,
}: Readonly<{
  watchlistId: string;
  storeId: string;
  scene: SeriesScene;
  /** Why the image enters no figure; null: it does. */
  excluded: ExclusionReason | null;
  /** It waits for the answer whether the store was there. */
  asksPresence?: boolean;
  onSaved: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const review = scene.review;
  const [use, setUse] = useState<Use>(review?.excluded ?? USED);
  const [count, setCount] = useState(String(review?.handCount ?? ""));
  const [note, setNote] = useState(review?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [opinion, setOpinion] = useState<SceneOpinion | null>(null);
  const byApp = excluded != null && excluded !== "excluded-by-user";
  // A proposal only while the image is used: the user has not decided yet.
  const hint = excluded == null ? sceneHint(scene.quality) : null;
  const number = count.trim() === "" ? undefined : Number(count);
  const invalid =
    number != null &&
    (!Number.isInteger(number) || number < 0 || number > 100_000);
  const reviewWith = (
    as: Use,
    present: boolean,
  ): Omit<SceneReview, "reviewedAt"> => ({
    ...(as === USED ? {} : { excluded: as }),
    ...(present && as === USED ? { storePresent: true } : {}),
    ...(number == null || invalid ? {} : { handCount: number }),
    ...(note.trim() ? { note: note.trim() } : {}),
  });
  const next = reviewWith(use, review?.storePresent === true);
  const dirty =
    next.excluded !== review?.excluded ||
    next.handCount !== review?.handCount ||
    next.note !== review?.note;

  async function save(wanted = next): Promise<void> {
    setBusy(true);
    try {
      await window.api.reviewScene({
        watchlistId,
        storeId,
        key: scene.key,
        review: reviewIsEmpty(wanted) ? null : wanted,
      });
      onSaved();
    } catch (error) {
      notify.failed(error, t("review.failed"));
    } finally {
      setBusy(false);
    }
  }

  /** A second look by the AI model; shown, stored nowhere. */
  async function ask(): Promise<void> {
    setAsking(true);
    try {
      setOpinion(
        await window.api.sceneOpinion({ watchlistId, storeId, key: scene.key }),
      );
    } catch (error) {
      notify.failed(error, t("review.opinion.failed"));
    } finally {
      setAsking(false);
    }
  }

  /** Whether the store was there; stored at once, like a tick. */
  function answer(as: Use, present: boolean): void {
    setUse(as);
    void save(reviewWith(as, present));
  }

  return (
    <form
      className="space-y-3 rounded-lg border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !invalid) void save();
      }}
    >
      <h3 className="text-sm font-medium">
        {t("review.title", {
          date: captureDate(
            scene.image.capturedAt,
            capturePrecision(scene.image),
          ),
        })}
      </h3>
      {asksPresence && (
        <div
          role="group"
          aria-labelledby={`${id}-presence`}
          className="space-y-2 rounded-lg border border-primary bg-primary/5 p-3"
          data-testid="presence"
        >
          <p className="text-sm font-medium" id={`${id}-presence`}>
            {t("review.presence.title")}
          </p>
          <p className="text-xs">{t("review.presence.text")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => answer(USED, true)}
            >
              {t("review.presence.yes")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => answer("not-open-yet", false)}
            >
              {t("review.presence.notYet")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => answer("closed-down", false)}
            >
              {t("review.presence.closed")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("review.presence.scope")}
          </p>
        </div>
      )}
      {review?.storePresent && (
        <p className="text-xs">
          {t("review.presence.confirmed")}{" "}
          <Button
            variant="link"
            size="inline"
            className="text-xs"
            disabled={busy}
            onClick={() => answer(USED, false)}
          >
            {t("review.presence.undo")}
          </Button>
        </p>
      )}
      {hint && (
        <p className="text-xs" data-testid="scene-hint">
          {t(`review.hint.${hint}`)}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {byApp ? (
          <div className="grid content-start gap-1.5 text-xs">
            <p className="leading-none font-medium">{t("review.leftOut")}</p>
            <p className="text-sm">{t(`exclusion.${excluded}`)}</p>
          </div>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-use`} className="text-xs">
              {t("review.use")}
            </Label>
            <SelectField
              id={`${id}-use`}
              className="w-full"
              value={use}
              onChange={(value: Use) => setUse(value)}
              options={[
                { value: USED, label: t("review.used") },
                ...SCENE_EXCLUSION_REASONS.map((reason) => ({
                  value: reason,
                  label: t(`review.reason.${reason}`),
                })),
              ]}
            />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-count`} className="text-xs">
            {t("review.handCount")}
          </Label>
          <Input
            id={`${id}-count`}
            className="h-8"
            inputMode="numeric"
            value={count}
            aria-invalid={invalid || undefined}
            onChange={(event) => setCount(event.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-note`} className="text-xs">
          {t("review.note")}
        </Label>
        <Input
          id={`${id}-note`}
          className="h-8"
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex items-center gap-3">
        <BusyButton type="button" busy={asking} onClick={() => void ask()}>
          {t("review.opinion.ask")}
        </BusyButton>
        {opinion && (
          <p className="text-xs" role="status" data-testid="scene-opinion">
            {t("review.opinion.says", {
              model: opinion.model,
              verdict: t(`review.opinion.verdict.${opinion.verdict}`),
            })}
          </p>
        )}
      </div>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-muted-foreground">{t("review.help")}</p>
        <Button type="submit" size="sm" disabled={!dirty || invalid || busy}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

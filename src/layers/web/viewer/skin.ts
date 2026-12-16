import { Effect, Option, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"

export const Skin = Schema.Literals(["swarm", "github", "vscode"])

export type Skin = typeof Skin.Type

export interface SkinLabels {
  readonly legend: string
  readonly names: Readonly<Record<Skin, string>>
}

const SKINS: ReadonlyArray<Skin> = ["swarm", "github", "vscode"]

const SKIN_KEY = "swarm-review/skin"

export const SkinChoice = Html.ref("swarm-review/SkinChoice", "input")

export const readSkin: Effect.Effect<Skin> = Effect.try({ try: () => localStorage.getItem(SKIN_KEY), catch: () => "unreadable" }).pipe(
  Effect.match({
    onFailure: (): Skin => "swarm",
    onSuccess: (stored): Skin => Option.getOrElse(Schema.decodeUnknownOption(Skin)(stored), (): Skin => "swarm")
  })
)

export const StoreSkin = Command.make("swarm-review/StoreSkin", { args: { skin: Skin } }, ({ skin }) =>
  Effect.try({
    try: () => {
      localStorage.setItem(SKIN_KEY, skin)
    },
    catch: () => "not stored"
  }).pipe(Effect.match({ onFailure: () => Component.noop, onSuccess: () => Component.noop }))
)

export const SkinSwitcher = <M>(h: Html.H<M>, labels: SkinLabels, skin: Skin, chose: (skin: Skin) => M) =>
  h.fieldset.class("skins").children(
    h.legend.class("skins-legend").children(labels.legend),
    SKINS.map((choice) =>
      h.label
        .key(choice)
        .class("skin", choice === skin && "chosen")
        .children(
          h.input
            .ref(SkinChoice.at(choice))
            .attrs({ type: "radio", name: "swarm-review-skin", value: choice })
            .checked(choice === skin)
            .on("change", chose(choice)),
          h.span.children(labels.names[choice])
        )
    )
  )

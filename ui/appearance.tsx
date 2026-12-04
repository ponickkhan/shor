import { useRef, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { Check, Monitor, Moon, Sun, SunMoon } from "lucide-react"
import { Button } from "./components/button"
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "./components/popover"

const options = [
  { value: "system", name: "System", icon: Monitor },
  { value: "light", name: "Light", icon: Sun },
  { value: "dark", name: "Dark", icon: Moon },
]
declare global {
  interface Window {
    shorAppearance: {
      preference(): string
      subscribe(listener: () => void): () => void
      set(value: string): void
    }
  }
}
const theme = window.shorAppearance

function Appearance() {
  const selected = useSyncExternalStore(theme.subscribe, theme.preference)
  const group = useRef<HTMLFieldSetElement>(null)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button id="appearanceButton" variant="outline" size="sm" aria-label="Theme" title={"Theme · " + selected}>
          <SunMoon aria-hidden="true" /><span>Theme</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent id="appearance" align="end" collisionPadding={10} sideOffset={8}
        aria-labelledby="appearanceTitle" onOpenAutoFocus={event => {
          event.preventDefault()
          group.current?.querySelector<HTMLInputElement>("input:checked")?.focus()
        }}>
        <PopoverHeader><PopoverTitle id="appearanceTitle">Appearance</PopoverTitle></PopoverHeader>
        <fieldset ref={group} aria-labelledby="appearanceTitle">
          {options.map(({value, name, icon: Icon}) => (
            <label key={value} data-choice={value}>
              <input type="radio" name="appearance" value={value} checked={selected === value}
                onChange={() => theme.set(value)} />
              <span className="themeSwatch" aria-hidden="true"><i /><b /></span>
              <span className="themeCaption"><Icon size={14} />{name}</span>
              {selected === value && <Check className="themeCheck" size={13} aria-hidden="true" />}
            </label>
          ))}
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}

const mount = document.getElementById("appearanceMount")
if (mount) createRoot(mount).render(<Appearance />)

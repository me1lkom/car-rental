import { carImage, carName } from "../api"

export function CarImage({ car, src, className }) {
  return <img className={className} src={src || carImage(car)} alt={carName(car)}
    onError={({ currentTarget }) => {
      if (currentTarget.getAttribute("src") !== "/car-placeholder.svg") currentTarget.src = "/car-placeholder.svg"
    }} />
}

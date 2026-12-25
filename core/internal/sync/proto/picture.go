package proto

// MaxPicture is how large a sealed photo for a notification can be.
const MaxPicture = 256 << 10

// Picture is a sealed photo for a notification in a browser (POST /v1/pictures, GET /v1/pictures/{id}).
type Picture struct {
	Data []byte `json:"data"`
}

type PictureID struct {
	ID string `json:"id"`
}

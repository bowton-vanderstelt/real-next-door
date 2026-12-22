const vocabulary = new Set(
	"a an the my our front back yard garden patio path lawn leaves leaf rake raking watering water plants sweep sweeping cleanup help with please need some looking for this weekend saturday sunday morning afternoon small large quick job outdoor outdoors and in on to by hand broom tools provided can you thank thanks i would like someone could flower beds flowers around trees tidy up".split(
		" ",
	),
);
export function safeCopy(value: string) {
	return /^[a-z ,.?!\n]*$/i.test(value) &&
		value
			.toLowerCase()
			.split(/[^a-z]+/)
			.every((word) => !word || vocabulary.has(word))
		? value
		: "";
}

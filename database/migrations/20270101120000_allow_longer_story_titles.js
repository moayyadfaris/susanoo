// The API has always accepted titles of up to 500 characters, but saving more than 200 failed
exports.up = knex => knex.schema.alterTable('stories', table => {
  table.string('title', 500).notNullable().alter()
})

// Fails, without changing anything, while there are longer titles
exports.down = knex => knex.schema.alterTable('stories', table => {
  table.string('title', 200).notNullable().alter()
})

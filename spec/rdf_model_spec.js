const RDFModel = require("../src/rdf_model");
const { createEngine, execute } = require("./helpers/engine_helper");

describe("RDFModel", () => {
    it("should filter graphs", async () => {
        const engine = await createEngine();

        const query =
            'PREFIX foaf: <http://xmlns.com/foaf/0.1/>\
                         PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>\
                         PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\
                         PREFIX : <http://example.org/people/>\
                         INSERT DATA {\
                         :alice\
                             rdf:type        foaf:Person ;\
                             foaf:name       "Alice" ;\
                             foaf:mbox       <mailto:alice@work> ;\
                             foaf:knows      :bob \
                             .\
                         :bob\
                             rdf:type        foaf:Person ;\
                             foaf:name       "Bob" ; \
                             foaf:knows      :alice ;\
                             foaf:mbox       <mailto:bob@work> ;\
                             foaf:mbox       <mailto:bob@home> \
                             .\
                         }';
        await execute(engine, query);

        const graph = await execute(
            engine,
            "PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>\
                                PREFIX  foaf:       <http://xmlns.com/foaf/0.1/>\
                                CONSTRUCT { ?s ?p ?o . }\
                                WHERE {\
                                  ?s ?p ?o .\
                                }",
        );
        expect(graph.length).toBe(9);

        const rdf = RDFModel.rdf;

        let results = graph.filter(rdf.filters.describes("http://example.org/people/alice"));

        const resultsCount = results.toArray().length;

        const resultsSubject = results.filter(rdf.filters.s("http://example.org/people/alice"));
        const resultsObject = results.filter(rdf.filters.o("http://example.org/people/alice"));

        expect(resultsObject.toArray().length).toBe(1);
        expect(resultsObject.toArray().length + resultsSubject.toArray().length).toBe(resultsCount);

        // filter the graph to find all subjects with an "rdf:type" of "foaf:Person"
        const filter = rdf.filters.type(rdf.resolve("foaf:Person"));
        results = graph.filter(filter);
        const people = [];
        results.forEach((t) => {
            // iterate over the results, creating a filtered graph for each subject found
            // and pass that graph to a display function
            people.push(graph.filter(rdf.filters.s(t.subject)));
        });

        expect(people.length).toBe(2);
    });

    it("should add actions to a graph", () => {
        const rdf = RDFModel.rdf;
        const graph = rdf.createGraph();
        graph.addAction(
            rdf.createAction(rdf.filters.p(rdf.resolve("foaf:name")), (triple) => {
                let name = triple.object.valueOf();
                name = name.slice(0, 1).toUpperCase() + name.slice(1, name.length);
                triple.object = rdf.createNamedNode(name);
                return triple;
            }),
        );

        rdf.setPrefix("ex", "http://example.org/people/");
        graph.add(
            rdf.createTriple(
                rdf.createNamedNode(rdf.resolve("ex:Alice")),
                rdf.createNamedNode(rdf.resolve("foaf:name")),
                rdf.createLiteral("alice"),
            ),
        );

        graph.add(
            rdf.createTriple(
                rdf.createNamedNode(rdf.resolve("ex:Alice")),
                rdf.createNamedNode(rdf.resolve("foaf:knows")),
                rdf.createNamedNode(rdf.resolve("ex:Bob")),
            ),
        );

        expect(graph.length).toBe(2);
        let triples = graph.match(null, rdf.createNamedNode(rdf.resolve("foaf:name")), null).toArray();
        expect(triples.length).toBe(1);
        expect(triples[0].object.valueOf()).toBe("Alice");

        triples = graph.match(null, rdf.createNamedNode(rdf.resolve("foaf:knows")), null).toArray();

        expect(triples.length).toBe(1);
        expect(triples[0].object.valueOf()).toBe("http://example.org/people/Bob");
    });

    it("should serialize a graph to N-Triples", () => {
        // an own environment: the blank node label and the prefixes don't depend on other specs
        const rdf = new RDFModel.RDFEnvironment();
        const graph = new rdf.createGraph();

        rdf.setPrefix("earl", "http://www.w3.org/ns/earl#");
        rdf.setDefaultPrefix("http://www.w3.org/ns/earl#");
        rdf.setPrefix("rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#");

        graph.add(
            rdf.createTriple(
                rdf.createBlankNode(),
                rdf.createNamedNode("rdf:type"),
                rdf.createNamedNode("http://test.com/MyClass"),
            ),
        );

        graph.add(
            rdf.createTriple(
                rdf.createNamedNode("earl:test"),
                rdf.createNamedNode("rdf:type"),
                rdf.createNamedNode("http://test.com/MyClass"),
            ),
        );

        graph.add(
            rdf.createTriple(
                rdf.createNamedNode("earl:test"),
                rdf.createNamedNode(":test"),
                rdf.createLiteral("alice"),
            ),
        );

        const parts = graph.toNT().split("\r\n");

        expect(parts[0]).toBe("_:0 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://test.com/MyClass> . ");
        expect(parts[1]).toBe(
            "<http://www.w3.org/ns/earl#test> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://test.com/MyClass> . ",
        );
        expect(parts[2]).toBe('<http://www.w3.org/ns/earl#test> <http://www.w3.org/ns/earl#test> "alice" . ');
        expect(parts[3]).toBe("");
    });

    it("should serialize a literal", () => {
        const rdf = RDFModel.rdf;
        const literal = rdf.createLiteral("alice", null, "http://www.w3.org/2001/XMLSchema#string");
        expect(literal.toString()).toBe('"alice"^^<http://www.w3.org/2001/XMLSchema#string>');
    });

    it("should give the value of an xsd:boolean literal, ignoring whitespace around it", () => {
        const rdf = RDFModel.rdf;
        const boolean = "http://www.w3.org/2001/XMLSchema#boolean";

        expect(rdf.createLiteral(" true ", null, boolean).valueOf()).toBe(true);
        expect(rdf.createLiteral("0", null, boolean).valueOf()).toBe(false);
        expect(rdf.createLiteral("maybe", null, boolean).valueOf()).toBe(undefined);
    });

    it("should resolve URIs with the default namespace", () => {
        const rdf = RDFModel.rdf;
        rdf.prefixes.defaultNs = undefined;
        expect(rdf.prefixes.defaultNs).toBe(undefined);
        expect(rdf.prefixes.resolve(":test")).toBe(null);
        expect(rdf.prefixes.shrink("http://something.com/vocab/test")).toBe("http://something.com/vocab/test");
        rdf.prefixes.setDefault("http://something.com/vocab/");
        expect(rdf.prefixes.shrink("http://something.com/vocab/test")).toBe("http://something.com/vocab/test");
        expect(rdf.prefixes.resolve(":test")).toBe("http://something.com/vocab/test");
    });

    it("should serialize a named node", () => {
        const node = RDFModel.rdf.createNamedNode("http://www.w3.org/People/Berners-Lee/card#i");
        expect(node.toString()).toBe("http://www.w3.org/People/Berners-Lee/card#i");
    });

    it("should give each node and the environment its own non-enumerable constructor", () => {
        // an own environment, so the blank node it creates doesn't shift the labels of other specs
        const rdf = new RDFModel.RDFEnvironment();
        const instances = [
            { instance: rdf, own: RDFModel.RDFEnvironment, parent: RDFModel.Profile },
            { instance: rdf.createBlankNode(), own: RDFModel.BlankNode, parent: RDFModel.RDFNode },
            { instance: rdf.createLiteral("alice"), own: RDFModel.Literal, parent: RDFModel.RDFNode },
            {
                instance: rdf.createNamedNode("http://example.org/alice"),
                own: RDFModel.NamedNode,
                parent: RDFModel.RDFNode,
            },
        ];
        instances.forEach(({ instance, own, parent }) => {
            expect(instance.constructor).toBe(own);
            expect(instance instanceof parent).toBe(true);
            expect(Object.getOwnPropertyDescriptor(own.prototype, "constructor").enumerable).toBe(false);
        });
    });
});

describe("RDFModel graph term identity", () => {
    const rdf = RDFModel.rdf;
    const subject = rdf.createNamedNode("http://example.com/s");
    const predicate = rdf.createNamedNode("http://example.com/p");
    const xsd = "http://www.w3.org/2001/XMLSchema#";
    const withObject = (object) => rdf.createTriple(subject, predicate, object);

    describe("#equals()", () => {
        [
            [
                "should distinguish different language tags",
                rdf.createLiteral("chat", "en"),
                rdf.createLiteral("chat", "fr"),
                false,
            ],
            [
                "should distinguish different datatypes",
                rdf.createLiteral("1", null, xsd + "integer"),
                rdf.createLiteral("1", null, xsd + "string"),
                false,
            ],
            [
                "should compare language tags case-insensitively",
                rdf.createLiteral("chat", "FR-ca"),
                rdf.createLiteral("chat", "fr-CA"),
                true,
            ],
            [
                "should equate plain and xsd:string literals",
                rdf.createLiteral("text"),
                rdf.createLiteral("text", null, xsd + "string"),
                true,
            ],
            [
                "should keep lexical forms distinct even when values agree",
                rdf.createLiteral("01", null, xsd + "integer"),
                rdf.createLiteral("1", null, xsd + "integer"),
                false,
            ],
        ].forEach(([name, left, right, expected]) => {
            it(name, () => {
                const result = left.equals(right);

                expect(result).toBe(expected);
            });
        });
    });

    describe("#add()", () => {
        it("should not conflate blank and named subjects with the same string form", () => {
            const graph = rdf.createGraph();
            const object = rdf.createLiteral("object");
            const blank = rdf.createTriple(new RDFModel.BlankNode(0), predicate, object);
            const named = rdf.createTriple(new RDFModel.NamedNode("_:0"), predicate, object);
            graph.add(blank);

            graph.add(named);
            const triples = graph.toArray();

            expect(triples).toEqual([blank, named]);
        });

        it("should deduplicate case variants and plain xsd:string forms", () => {
            const english = withObject(rdf.createLiteral("text", "en"));
            const plain = withObject(rdf.createLiteral("text"));

            const graph = rdf.createGraph([
                english,
                withObject(rdf.createLiteral("text", "EN")),
                plain,
                withObject(rdf.createLiteral("text", null, xsd + "string")),
            ]);
            const result = graph.toArray();

            expect(result).toEqual([english, plain]);
        });
    });

    describe("#match()", () => {
        it("should find only the requested language", () => {
            const english = withObject(rdf.createLiteral("chat", "en"));
            const french = withObject(rdf.createLiteral("chat", "fr"));
            const graph = rdf.createGraph([english, french]);

            const result = graph.match(null, null, rdf.createLiteral("chat", "FR")).toArray();

            expect(result).toEqual([french]);
        });
    });

    describe("#remove()", () => {
        it("should remove and re-add the requested literal without changing other languages", () => {
            const english = withObject(rdf.createLiteral("chat", "en"));
            const french = withObject(rdf.createLiteral("chat", "fr"));
            const graph = rdf.createGraph([english, french]);

            graph.remove(withObject(rdf.createLiteral("chat", "FR")));
            const remaining = [...graph.toArray()];

            expect(remaining).toEqual([english]);

            graph.add(french);
            const restored = graph.toArray();

            expect(restored).toEqual([english, french]);
        });
    });

    describe("#removeMatches()", () => {
        it("should remove only the requested datatype", () => {
            const number = withObject(rdf.createLiteral("1", null, xsd + "integer"));
            const string = withObject(rdf.createLiteral("1", null, xsd + "string"));
            const graph = rdf.createGraph([number, string]);

            graph.removeMatches(null, null, rdf.createLiteral("1"));
            const remaining = graph.toArray();

            expect(remaining).toEqual([number]);
        });
    });

    describe("#addAction()", () => {
        it("should rebuild duplicate keys and length after applying an action to existing triples", () => {
            const graph = rdf.createGraph([withObject(rdf.createLiteral("one")), withObject(rdf.createLiteral("two"))]);
            const combined = withObject(rdf.createLiteral("combined"));

            graph.addAction(() => combined, true);
            const transformed = [...graph.toArray()];
            const length = graph.length;

            expect(transformed).toEqual([combined]);
            expect(length).toBe(1);

            graph.add(combined);
            const afterAdd = graph.toArray();

            expect(afterAdd).toEqual([combined]);
        });
    });
});
